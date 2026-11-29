// A different name, expiry or count means a different strip: nothing about the earlier one is carried over,
// and the first answer about the new one says so (session-memory, "Label gathered across reads").
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, reading, expired } from './helpers.js';

const DIFFERENT = 'This is a different strip.';
const crocin = (over = {}) => reading({ name: 'Crocin', ...over });
const times = (t, text) => t.said.filter((s) => s.text.includes(text)).length;

test('Different strip: the first answer about Crocin says it is a different strip, once', async () => {
  const t = setup({ readings: [reading(), crocin()] });
  await t.hear('What is this tablet?');
  assert.equal(times(t, DIFFERENT), 0, 'not for the first strip');
  t.clear();
  await t.hear('What is this tablet?');
  assert.ok(t.said[0].text.startsWith(`${DIFFERENT} This is Crocin`), t.said[0].text);
  assert.doesNotMatch(t.text(), /Dolo/);
  t.clear();
  await t.hear('When does it expire?');
  assert.equal(times(t, DIFFERENT), 0, 'said once');
});

test('Different strip, then the expiry: Crocin\'s expiry is given, never Dolo 650\'s', async () => {
  const t = setup({ readings: [reading(), crocin({ expiry: { year: 2028, month: 5, day: null } })] });
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear('When does it expire?');
  assert.ok(t.said[0].text.startsWith(`${DIFFERENT} The expiry is on May 2028.`), t.said[0].text);
  assert.doesNotMatch(t.text(), /February 2027|Dolo/);
});

test('Same name, different expiry: the expired warning still comes first', async () => {
  const t = setup({ readings: [reading(), expired()] });
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear('What is this tablet?');
  assert.ok(t.said[0].text.startsWith(`Warning: this has expired. Please do not take it. ${DIFFERENT}`), t.said[0].text);
});

test('Different count: 6 counted, then 9 with nothing taken, is a different strip', async () => {
  const t = setup({ counts: [{ count: 6 }, { count: 9 }] });
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear('How many are left?');
  assert.ok(t.said[0].text.startsWith(`${DIFFERENT} I can see 9 tablets.`), t.text());
  assert.equal(t.view().tiles.count, '9');
  t.clear();
  await t.hear('How many are left?');
  assert.equal(t.said[0].text, 'I can see 9 tablets.', 'the same strip again: no announcement');
});

test('Same count: the remembered count is given, with no label read and no request', async () => {
  const t = setup({ counts: [{ count: 6 }] });
  await t.hear('What is this tablet?');
  const reads = t.captures();
  t.clear();
  await t.hear('How many are left?');
  assert.equal(t.said[0].text, 'I can see 6 tablets.');
  assert.equal(t.captures(), reads);
  assert.equal(t.countCalls(), 2, 'counted once more to check the strip');
});

test('Count failing on the check: the remembered count is used', async () => {
  const t = setup({ counts: [{ count: 6 }, { count: null }] });
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear('How many are left?');
  assert.equal(t.said[0].text, 'I can see 6 tablets.');
});

test('Tablet taken is not a different strip: one less after "I took one"', async () => {
  const t = setup({ counts: [{ count: 6 }, { count: 5 }] });
  await t.hear('What is this tablet?');
  await t.hear('I took one');
  t.clear();
  await t.hear('How many are left?');
  assert.match(t.said[0].text, /^I can see 5 tablets\./);
  assert.equal(times(t, DIFFERENT), 0);
});

test('Nothing carried over: after a switch, what was told about the old strip is offered again for the new one', async () => {
  const t = setup({ counts: [{ count: 6 }, { count: 9 }] });
  await t.hear('What is this tablet?');
  assert.ok(!t.said.some((s) => /^Do you want to know what this medicine is\?/.test(s.text)), 'already told for the first strip');
  t.clear();
  await t.hear('How many are left?');
  assert.equal(t.said.at(-1).text, 'Do you want to know what this medicine is?');
});

test('Nothing carried over to the model: no turn about Dolo 650 is sent after the switch to Crocin', async () => {
  const act = (topic) => ({ action: { name: 'read_medicine', args: { topic } } });
  const t = setup({ readings: [reading(), crocin()], agent: { decide: async (r) => act(/expire/.test(r.text) ? 'expiry' : 'identify') } });
  await t.hear('What is this tablet?');
  const before = t.agentRequests.length;
  await t.hear('Is this one different?');
  await t.hear('When does it expire?');
  const after = t.agentRequests.slice(before);
  assert.ok(after.length >= 3, 'decide and word requests were made');
  const firstDecide = after[0];
  assert.match(JSON.stringify(firstDecide.history), /Dolo/, 'before the look, the old strip is still the one in hand');
  for (const request of after.slice(1)) assert.doesNotMatch(JSON.stringify(request.history), /Dolo/, request.mode);
  assert.match(t.said.at(-1).text, /^The expiry is on/);
});
