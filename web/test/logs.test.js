// platform-and-privacy: Logging (browser side), and service-health-checks: Health in Settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLog, toEntry, BATCH, MAX_ENTRY } from '../js/io/logs.js';
import { serviceRows } from '../js/ui/helpers.js';

const quiet = () => { const debug = console.debug; console.debug = () => {}; return () => { console.debug = debug; }; };

test('Browser flow logged: entries are kept on the device and sent in batches, with their text', () => {
  const restore = quiet();
  const sent = [];
  const { log, flush, entries } = createLog({ send: (batch, beacon) => sent.push({ batch, beacon }), now: () => 5 });
  log({ stage: 'turn', outcome: 'ok', durationMs: 812, detail: { heard: 'When does Dolo 650 expire?' } });
  log({ stage: 'camera', outcome: 'error', code: 'NotAllowedError' });
  assert.equal(sent.length, 0, 'nothing is sent until the next flush');
  flush();
  assert.equal(entries.length, 2);
  assert.deepEqual(sent[0].batch[0], { at: 5, stage: 'turn', outcome: 'ok', durationMs: 812, detail: { heard: 'When does Dolo 650 expire?' } });
  assert.equal(sent[0].beacon, false);
  flush(true);
  assert.equal(sent.length, 1, 'an entry is sent once');
  log({ stage: 'speak', outcome: 'ok' });
  flush(true);
  assert.equal(sent[1].beacon, true, 'when the page closes, a beacon');
  restore();
});

test('at most 50 entries go in one batch', () => {
  const restore = quiet();
  const sent = [];
  const { log, flush } = createLog({ send: (batch) => sent.push(batch.length) });
  for (let i = 0; i < 120; i += 1) log({ stage: 'speech', outcome: 'ok' });
  flush();
  assert.deepEqual(sent, [BATCH, BATCH, 20]);
  restore();
});

test('Server unreachable: entries stay on the device, are not sent again, and nothing throws', async () => {
  const restore = quiet();
  let tries = 0;
  const { log, flush, entries } = createLog({ send: async () => { tries += 1; throw new TypeError('Failed to fetch'); } });
  log({ stage: 'turn', outcome: 'ok' });
  flush();
  await new Promise((r) => setTimeout(r, 0));
  flush();
  assert.equal(tries, 1);
  assert.equal(entries.length, 1);
  const throwing = createLog({ send: () => { throw new Error('no network'); } });
  throwing.log({ stage: 'turn', outcome: 'ok' });
  assert.doesNotThrow(() => throwing.flush());
  restore();
});

test('No images, audio or keys, and never longer than the server takes: text is cut', () => {
  const long = toEntry({ stage: 'label', outcome: 'ok', detail: { text: 'x'.repeat(5000) } }, 1);
  assert.equal(long.detail.text.length, 1000);
  const many = toEntry({ stage: 'label', outcome: 'ok', detail: { a: 'x'.repeat(1500), b: 'y'.repeat(1500), c: 'z'.repeat(1500), d: 'w'.repeat(1500) } }, 1);
  assert.ok(JSON.stringify(many).length <= MAX_ENTRY, 'several long fields are cut further');
  const odd = toEntry({ stage: 'label', outcome: 'maybe', code: 7, detail: { expiry: { month: 5, year: 2030 }, gone: undefined, n: 3 } }, 1);
  assert.deepEqual(odd, { at: 1, stage: 'label', outcome: 'ok', code: '7', detail: { expiry: '{"month":5,"year":2030}', n: 3 } });
});

test('Health in Settings: each service as working, down, not set or not checked yet', () => {
  const t = { serviceOk: 'Working', serviceDown: 'Down', serviceNotSet: 'Not set', serviceUnchecked: 'Not checked yet' };
  assert.deepEqual(serviceRows({ roboflow: 'down', google: 'ok', sarvam: 'not_set' }, t), [
    { name: 'Roboflow', state: 'Down' }, { name: 'Google Cloud Vision', state: 'Working' }, { name: 'Sarvam', state: 'Not set' }]);
  assert.deepEqual(serviceRows(undefined, t).map((r) => r.state), ['Not checked yet', 'Not checked yet', 'Not checked yet'], 'no status yet');
});
