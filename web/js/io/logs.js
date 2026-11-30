// The operation log (platform-and-privacy decision 13). Entries are kept on the device, the last `size` of them,
// and sent to the app server in batches, which writes each one to the Docker log. They may hold what was heard,
// label text and replies, cut to TEXT_LIMIT characters, never images or audio. A batch that cannot be sent is
// dropped and never sent again, so logging can never hold up or break a flow.
export const TEXT_LIMIT = 1000;
export const MAX_ENTRY = 3900; // the server refuses an entry over 4,000 characters
export const BATCH = 50; // the server takes at most 50 entries at once

const simple = (v) => v === null || typeof v === 'number' || typeof v === 'boolean';

function shorten(detail, limit) {
  return Object.fromEntries(Object.entries(detail).filter(([, v]) => v !== undefined).slice(0, 20)
    .map(([k, v]) => [k, simple(v) ? v : (typeof v === 'string' ? v : JSON.stringify(v) ?? String(v)).slice(0, limit)]));
}

export function toEntry(entry, at) {
  const out = { at, ...entry, stage: String(entry.stage).slice(0, 60), outcome: entry.outcome === 'error' ? 'error' : 'ok' };
  if (entry.code != null) out.code = String(entry.code).slice(0, 120);
  if (!entry.detail) return out;
  for (let limit = TEXT_LIMIT; ; limit = Math.floor(limit / 2)) {
    out.detail = shorten(entry.detail, limit);
    if (JSON.stringify(out).length <= MAX_ENTRY || limit < 50) return out;
  }
}

export function createLog({ send, size = 200, now = Date.now }) {
  const entries = [];
  let queue = [];
  function log(entry) {
    const kept = toEntry(entry, now());
    entries.push(kept);
    if (entries.length > size) entries.shift();
    queue.push(kept);
    if (queue.length > size) queue.shift();
    console.debug('[voai]', kept.stage, kept.outcome, kept.durationMs ?? '', kept.code ?? '');
  }
  // `beacon` when the page is closing: the browser may still deliver it after the page has gone.
  function flush(beacon = false) {
    const pending = queue;
    queue = [];
    for (let i = 0; i < pending.length; i += BATCH) {
      try {
        Promise.resolve(send(pending.slice(i, i + BATCH), beacon)).catch(() => {});
      } catch { /* dropped: the app goes on */ }
    }
  }
  return { log, flush, entries };
}
