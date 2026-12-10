// Camera frames -> cleanup worker -> OCR on every copy -> two-copy agreement.
import { emptyReading } from 'voai-core/label.js';
import { countFrames, readCloud, readOriented, readWith, unrotate } from 'voai-core/reading.js';
import { postFallback, postOcr } from './api.js';

const DETECTION = { textDetLimitSideLen: 736, textDetLimitType: 'max' };
// textReader names the label text reader in use (TEXT_READER on the server): 'google' or 'device'.
export function createVision(camera, { textReader = () => 'device' } = {}) {
  const worker = new Worker('/vendor/cleanup.worker.js');
  const pending = new Map();
  let nextId = 0;
  worker.onmessage = ({ data }) => {
    const job = pending.get(data.id);
    pending.delete(data.id);
    if (data.error) job?.reject(new Error(data.error));
    else job?.resolve(data.result);
  };

  const clean = (frames) => new Promise((resolve, reject) => {
    const id = (nextId += 1);
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, frames }, frames.map((f) => f.data.buffer));
  });

  let ocr = null;
  function loadOcr() {
    ocr ??= import('/vendor/ocr.js').then((m) => m.createOcr()).catch((error) => {
      ocr = null; // allow a later retry
      throw error;
    });
    return ocr;
  }

  async function readCopy(engine, copy, turn = 0) {
    const view = turn ? rotateCopy(copy, turn) : copy;
    // Finding text on a smaller image is much faster; the words are still read from the full-size copy.
    const [result] = await engine.predict(new ImageData(new Uint8ClampedArray(view.data), view.width, view.height), DETECTION);
    // Boxes are mapped back to upright camera-frame pixels so every copy, every turn and the guidance share one frame.
    return result.items.map((item) => {
      const points = item.poly.map((p) => unrotate(Array.isArray(p) ? { x: p[0], y: p[1] } : p, turn, copy.width, copy.height));
      const xs = points.map((p) => p.x / copy.scale);
      const ys = points.map((p) => p.y / copy.scale);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return { text: item.text, score: item.score, box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } };
    });
  }

  // Load the models and OpenCV early so the first question is not slowed by them.
  const warmUp = () => {
    clean([{ width: 64, height: 48, data: new Uint8ClampedArray(64 * 48 * 4).fill(128) }]).catch(() => {});
    // Resolves to the reader in use (graphics chip or processor), or false if it could not load.
    // An older saved copy of the reader may not say which it is (the first reload after an update).
    return loadOcr().then((reader) => reader.kind?.() ?? 'wasm', () => false);
  };

  // One read at a time: the OCR engine is shared.
  let queue = Promise.resolve();
  const capture = (options) => {
    const next = queue.then(() => readLabel(options));
    queue = next.catch(() => {});
    return next;
  };

  async function readLabel({ cloud = true } = {}) {
    const frames = await camera.grabFrames();
    if (!frames.length) {
      return { reading: { ...emptyReading(), lines: [], frame: { width: 1, height: 1 } }, quality: { sharpness: 0, contrast: 0, brightness: 0, motion: 0 } };
    }
    const size = { width: frames[0].width, height: frames[0].height };
    const chosen = cloud ? textReader() : 'device'; // cloud: false is the read loop's cap (fewer-calls-core-flow)
    const colour = chosen !== 'device' ? frames.map((f) => ({ ...f, data: new Uint8ClampedArray(f.data) })) : null; // the worker takes the originals
    const cleaned = await clean(frames);
    // Text readers, swappable: each gives { lines, reading } or null. Cloud Vision reads the colour frames in any
    // direction; the device reader (PaddleOCR on the cleaned copies) is always the fallback.
    let device = null; // what the device reader cost, when it was the one used
    const readers = {
      google: () => readCloud(colour, cleaned.used, postOcr, cloudJpeg, cleaned.copies.find((c) => c.kind === 'enhanced')),
      device: async () => {
        const started = performance.now();
        const read = await readOriented(cleaned.copies, async (copy, turn) => readCopy(await loadOcr(), copy, turn));
        device = { turns: read.turns, readMs: Math.round(performance.now() - started) };
        return read;
      },
    };
    const { lines, reading } = await readWith(readers, chosen);
    // Guidance uses the copy that found the most text.
    reading.lines = lines.reduce((a, b) => (b.length > a.length ? b : a));
    reading.frame = size;
    return { reading, copies: lines, quality: cleaned.quality, frontCamera: camera.isFrontCamera(), ...device }; // copies: for the second reader
  }

  // Counting uses the server-side strip model only when one is configured. The model was trained on
  // colour photos, so it gets the two sharpest frames as captured, not the black-and-white cleaned copies.
  async function countTablets() {
    const frames = await camera.grabFrames();
    if (!frames.length) return { count: null };
    const colour = frames.map((f) => ({ ...f, data: new Uint8ClampedArray(f.data) })); // the worker takes the originals
    const { used } = await clean(frames);
    return countFrames(colour, used, async (frame) => postFallback(await toJpeg({ ...frame, scale: 1 })));
  }

  return { capture, countTablets, warmUp };
}

// `turn` quarter turns clockwise. Pixels are moved as whole 32-bit RGBA values.
export function rotateCopy(copy, turn) {
  const { width: w, height: h } = copy;
  const src = new Uint32Array(new Uint8ClampedArray(copy.data).buffer);
  const out = new Uint32Array(w * h);
  const ow = turn % 2 ? h : w;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const [nx, ny] = turn === 1 ? [h - 1 - y, x] : turn === 2 ? [w - 1 - x, h - 1 - y] : [y, w - 1 - x];
      out[ny * ow + nx] = src[y * w + x];
    }
  }
  return { ...copy, width: ow, height: turn % 2 ? w : h, data: new Uint8ClampedArray(out.buffer) };
}

// No wider than this goes to Cloud Vision: the enhanced copy of a 1920 px frame is 3840 px.
const CLOUD_WIDTH = 2560;
const cloudJpeg = (picture) => toJpeg(picture, CLOUD_WIDTH);
async function toJpeg(copy, maxWidth = Infinity) {
  let canvas = new OffscreenCanvas(copy.width, copy.height);
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(copy.data), copy.width, copy.height), 0, 0);
  if (copy.width > maxWidth) {
    const small = new OffscreenCanvas(maxWidth, Math.round(copy.height * maxWidth / copy.width));
    small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
    canvas = small;
  }
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  return toBase64(new Uint8Array(await blob.arrayBuffer()));
}

export function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
