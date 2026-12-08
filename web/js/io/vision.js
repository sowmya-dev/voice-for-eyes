// Camera frames -> cleanup worker -> OCR on every copy -> two-copy agreement.
import { extractFields, agree, emptyReading, labelIdOf } from '../core/label.js';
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
      google: () => readCloud(colour, cleaned.used, postOcr, undefined, cleaned.copies.find((c) => c.kind === 'enhanced')),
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

// The chosen reader first, then the device reader when it gives nothing or is not known here.
export async function readWith(readers, chosen) {
  const first = chosen !== 'device' && readers[chosen] ? await readers[chosen]() : null;
  return first ?? readers.device();
}

// Cloud Vision reads two differently made pictures: the sharpest colour frame, and the cleaned copy (aligned,
// averaged, enhanced). They misread in different places, so a field counts only when both agree. Without a cleaned
// copy, the two sharpest frames. Line boxes are scaled back to camera-frame pixels. Null: the device reader is used.
export async function readCloud(frames, used, post, encode = (picture) => toJpeg(picture, CLOUD_WIDTH), cleaned = null) {
  const picked = cleaned && used.length ? [frames[used[0]], cleaned] : used.slice(0, 2).map((index) => frames[index]);
  if (picked.length < 2) return null;
  const pages = await post(await Promise.all(picked.map(encode)));
  if (!pages) return null;
  const frameWidth = frames[0].width;
  const lines = pages.map((page) => {
    const k = page.width ? frameWidth / page.width : 1; // the picture sent may be larger or smaller than a frame
    const scaled = (b) => ({ x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k });
    return page.lines.map(({ text, score, box, size }) => ({ text, score, box: scaled(box), size: size == null ? size : size * k }));
  });
  return { lines, reading: agree(lines.map(extractFields)) };
}

// The two sharpest frames first: when both show the same number, that is the answer. When they differ, up to two
// more are asked, and a number counts only if at least two frames show it and no other number has as many
// (pill-count-flow). `count` is the full pockets of a whole strip, or a pill_present / no model's own count (which
// needs no strip outline); `empty` is the used pockets, for a model that cannot see full ones. No empty pocket is
// not reported: it cannot be told apart from no strip in view. `strips` is the most outlines either frame showed
// (0 from a detector that outlines none), so the app can ask to see just one. With neither, `why` says what to
// tell the person: 'unavailable' (the service), 'nothing_found', 'disagree', 'few_frames', or null when something
// was seen but not a whole strip.
const FRAMES_ASKED = 4;
// A frame with an approximate reading saw pockets too: it was unsure of one or two, so more frames are worth asking.
const sawPockets = (f) => f != null && (f.full?.length > 0 || f.empty?.length > 0 || Number.isInteger(f.count) || f.approx != null);

export async function countFrames(frames, used, post) {
  if (used.length < 2) return { count: null, empty: null, strips: 0, why: 'few_frames' };
  const size = { width: frames[0].width, height: frames[0].height };
  const votes = { count: new Map(), empty: new Map(), approx: new Map() };
  const approxOf = new Map(); // the vote key -> the reading it stands for
  const problems = [];
  const vote = (kind, n) => { if (n != null) votes[kind].set(n, (votes[kind].get(n) ?? 0) + 1); };
  const ranked = (kind) => [...votes[kind].values()].sort((a, b) => b - a);
  const decided = (kind) => { const [top = 0, next = 0] = ranked(kind); return top >= 2 && top > next; };
    const winner = (kind) => (decided(kind) ? [...votes[kind]].sort((a, b) => b[1] - a[1])[0][0] : null);
  const found = [];
  const order = used.slice(0, FRAMES_ASKED);
  // The two sharpest frames are asked together; only if they do not agree are the next two asked, together.
  const take = (f) => {
    found.push(f);
    // A pill_present / no model gives its own count, which needs no strip outline (decision 22).
    vote('count', Number.isInteger(f?.count) ? f.count : reliableCount(f, 1, size));
    vote('empty', f?.empty?.length > 0 || f?.emptyKnown ? f.empty.length : null); // a reader of every pocket can say none are empty
    if (f?.approx) { const key = `${f.approx.pills},${f.approx.empty},${f.approx.unsure}`; approxOf.set(key, f.approx); vote('approx', key); }
    if (f?.problem) problems.push(f.problem);
  };
  (await Promise.all(order.slice(0, 2).map((index) => post(frames[index])))).forEach(take);
  // Two frames showing the same approximate reading end the asking too: more frames would cost time for a small gain.
  const agree = votes.count.size === 1 ? decided('count') : votes.count.size === 0 && ((votes.empty.size === 1 && decided('empty')) || decided('approx'));
  if (!agree && found.some(sawPockets) && order.length > 2) (await Promise.all(order.slice(2).map((index) => post(frames[index])))).forEach(take); // two that saw nothing: more would not help
  const count = winner('count');
  const empty = winner('empty');
  const approx = count === null && decided('approx') ? approxOf.get(winner('approx')) : null;
  // The reason most frames gave no count, so the request can say what helps.
  const problem = count === null ? [...new Set(problems)].sort((a, b) => problems.filter((p) => p === b).length - problems.filter((p) => p === a).length)[0] : null;
  let why = null;
  if (count === null && empty === null) {
    if (found.some((f) => f == null)) why = 'unavailable';
    else if (!found.some(sawPockets)) why = 'nothing_found';
    else if (votes.count.size) why = 'disagree';
  }
  return { count, empty, ...(found.some((f) => f?.emptyKnown) && { emptyKnown: true }), strips: Math.max(0, ...found.map((f) => f?.strips ?? 0)), why, ...(approx && { approx }), ...(problem && { problem }) };
}

// Reads every copy upright and keeps what it finds. A strip can print the name along its length and the
// expiry across it, so each missing name or expiry is looked for at its own quarter turn: the averaged copy
// is read at each turn, and a turn that shows the field must be confirmed by a second copy at that turn.
// The turns are read one at a time and reading stops as soon as nothing is missing (`turns`: how many were read).
export async function readOriented(copies, read) {
  const upright = [];
  for (const copy of copies) upright.push(await read(copy, 0));
  const reading = agree(upright.map(extractFields));
  const missing = () => ['name', 'expiry'].filter((field) => !reading[field]);
  if (!missing().length) return { lines: upright, reading, turns: 0 };
  const probe = copies.find((c) => c.kind === 'averaged') ?? copies[0];
  const second = copies.find((c) => c.kind === 'enhanced' && c !== probe) ?? copies.find((c) => c !== probe);
  const used = [];
  let turns = 0;
  for (const turn of [1, 2, 3]) {
    if (!missing().length) break;
    const lines = await read(probe, turn);
    turns += 1;
    const t = { lines, fields: extractFields(lines), confirm: null };
    for (const field of missing()) {
      if (reading[field] || !t.fields[field]) continue;
      t.confirm ??= second ? await read(second, turn) : [];
      const agreed = agree([t.fields, extractFields(t.confirm)]);
      if (!agreed[field]) continue;
      // Anything else this turn confirms fills only what the upright reading left empty.
      for (const [key, value] of Object.entries(agreed)) {
        if (value !== null && !Array.isArray(value) && reading[key] == null) reading[key] = value;
      }
      if (!used.includes(t)) used.push(t);
    }
  }
  reading.labelId = labelIdOf(reading.name, reading.expiry);
  return { lines: [...upright, ...used.flatMap((t) => [t.lines, t.confirm])], reading, turns };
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

// A point in a copy turned `turn` quarter turns clockwise, back in the upright copy of size width x height.
export function unrotate({ x, y }, turn, width, height) {
  if (turn === 1) return { x: y, y: height - x };
  if (turn === 2) return { x: width - x, y: height - y };
  if (turn === 3) return { x: width - y, y: x };
  return { x, y };
}

// A count needs the whole strip in view and at least one full pocket, so a model that cannot see
// tablets never reports zero.
export function reliableCount(found, scale, size) {
  if (!found?.strip || !found.full.length) return null;
  const { x, y, w, h } = found.strip;
  const edge = 15;
  const whole = x / scale > edge && y / scale > edge && (x + w) / scale < size.width - edge && (y + h) / scale < size.height - edge;
  return whole ? found.full.length : null;
}

// No wider than this goes to Cloud Vision: the enhanced copy of a 1920 px frame is 3840 px.
const CLOUD_WIDTH = 2560;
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
