// Calls to the app server. Keys live there; the browser only learns whether they are set.
// With no server, no key is known: a key counts as missing only when the server says it is not set.
const NOTHING = { voice: false, cloud: false, visionFallback: false, textReader: 'device', agent: false, keys: {}, countKey: 'roboflow', reachable: false };

export async function getStatus() {
  try {
    const response = await fetch('/api/status', { cache: 'no-store' });
    return response.ok ? { ...NOTHING, ...(await response.json()), reachable: true } : NOTHING;
  } catch {
    return NOTHING;
  }
}

// Calls made and time spent waiting, by route, since the last takeCallStats(): counts and times only, never text.
let stats = {};
export function takeCallStats() {
  const taken = stats;
  stats = {};
  return taken;
}

async function post(path, body, timeoutMs) {
  const route = path.split('/')[2] === 'vision' ? 'fallback' : path.split('/')[2]; // /api/<route>
  const started = performance.now();
  try {
    const response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
    });
    return response.ok ? await response.json() : { error: 'unavailable' };
  } catch {
    return { error: 'unavailable' };
  } finally {
    const seen = (stats[route] ??= { n: 0, ms: 0 });
    seen.n += 1;
    seen.ms += Math.round(performance.now() - started);
  }
}

export const postCloud = (request) => post('/api/cloud', request, 30000);

// How long the browser waits for the agent: a little past the server's own limit (4 s to decide or word, 10 s to read a label).
export const agentWaitMs = (mode) => (mode === 'label' ? 12000 : 4500);

// The conversation agent: the model's decision or its wording. Null means the app uses its own rules and sentences.
export async function postAgent(request) {
  const result = await post('/api/agent', request, agentWaitMs(request.mode));
  return result.error ? null : result;
}

// Sarvam's voice for one reply, as WAV bytes. Null means the browser must stand in.
export async function fetchSpeech(text, lang, pace) {
  const result = await post('/api/tts', { text: text.slice(0, 2500), lang, pace }, 10000);
  if (!result.audio) return null;
  return Uint8Array.from(atob(result.audio), (c) => c.charCodeAt(0)).buffer;
}

// Label text from Google Cloud Vision, one page of lines per image. Null means read on the device instead.
export async function postOcr(images) {
  const result = await post('/api/ocr', { images }, 12000);
  return Array.isArray(result.pages) && result.pages.length === images.length ? result.pages : null;
}

export async function postFallback(imageJpeg) {
  const result = await post('/api/vision/fallback', { imageJpeg }, 15000);
  return result.error ? null : result;
}

// Log entries for the Docker log. Failures are ignored: the entries stay in the on-device log.
export async function sendLogs(entries, beacon = false) {
  const body = JSON.stringify({ entries });
  if (beacon && navigator.sendBeacon?.('/api/log', new Blob([body], { type: 'application/json' }))) return;
  await fetch('/api/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true });
}
