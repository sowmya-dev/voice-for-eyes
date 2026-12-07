// flow-metrics: Results per class (browser side).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, reading } from './helpers.js';

test('Label fields found and missing: the name and expiry are found, the batch is not', async () => {
  const t = setup({ readings: [reading({ packCount: null })], counts: [{ count: 4, empty: 6 }] });
  await t.hear('When does it expire?');
  const entry = t.logs.find((e) => e.stage === 'label');
  assert.ok(entry.detail.found.includes('name') && entry.detail.found.includes('expiry'), JSON.stringify(entry.detail));
  assert.ok(entry.detail.missing.includes('packCount'), JSON.stringify(entry.detail));
});

test('Count result logged: count, empty and strips', async () => {
  const t = setup({ readings: [reading({ packCount: 10 })], counts: [{ count: 4, empty: 6, strips: 1 }] });
  await t.hear('How many are left?');
  const entry = t.logs.find((e) => e.stage === 'count');
  assert.deepEqual(entry.detail, { count: 4, empty: 6, strips: 1 });
  assert.equal(entry.outcome, 'ok');
});
