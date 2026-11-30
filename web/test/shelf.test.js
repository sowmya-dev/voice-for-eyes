// Medicines shown earlier stay on a shelf for the session and can be asked about by name or by date, without the
// camera, through the same safety rules (session-memory, "Medicines shown earlier").
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, reading, expired } from './helpers.js';

const spasmonil = reading({ name: 'Spasmonil', expiry: { year: 2027, month: 11, day: null }, manufactured: { year: 2024, month: 12, day: null } });
const okacet = reading({ name: 'Okacet', ingredient: 'cetirizine', expiry: { year: 2029, month: 3, day: null } });
// Show Spasmonil, then Okacet, as a user would: "What is this tablet?" with each in front of the camera.
async function shown(...strips) {
  const t = setup({ readings: strips });
  for (let i = 0; i < strips.length; i += 1) await t.hear('What is this tablet?');
  t.clear();
  return t;
}

test('Earlier medicine by name: answered from the shelf, the camera not read', async () => {
  const t = await shown(spasmonil, okacet);
  const reads = t.captures();
  await t.hear('When does the Spasmonil expire?');
  assert.match(t.said[0].text, /^This is about Spasmonil, which you showed earlier\. The expiry is on November 2027\./, t.text());
  assert.equal(t.captures(), reads);
  t.clear();
  await t.hear('What is this tablet?');
  assert.match(t.text(), /Okacet/, 'the strip in hand is still Okacet');
});

test('Earlier medicine, expired: the warning still comes first', async () => {
  const old = expired({ name: 'Spasmonil' });
  const t = await shown(old, okacet);
  await t.hear('Can I take the Spasmonil?');
  assert.match(t.said[0].text, /^Warning: this has expired\. Please do not take it\. This is about Spasmonil/, t.text());
});

test('Asked by date: which one expires in 2029, or was made in 2024', async () => {
  const t = await shown(spasmonil, okacet);
  await t.hear('Which one expires in 2029?');
  assert.equal(t.said[0].text, 'Expiring in 2029: Okacet.');
  t.clear();
  await t.hear('Which one expires in November 2027?');
  assert.equal(t.said[0].text, 'Expiring in November 2027: Spasmonil.');
  t.clear();
  await t.hear('Which tablet was made in 2024?');
  assert.equal(t.said[0].text, 'Made in 2024: Spasmonil.');
});

test('No match for the date: said so', async () => {
  const t = await shown(spasmonil, okacet);
  await t.hear('Which one expires in 2031?');
  assert.equal(t.said[0].text, 'None of the medicines you showed matches 2031.');
  t.clear();
  await t.hear('Which one expires in March 2027?');
  assert.equal(t.said[0].text, 'None of the medicines you showed matches March 2027.', 'Spasmonil expires in November 2027, not March');
});

test('Which medicines were shown: all of them, by name', async () => {
  const t = await shown(spasmonil, okacet);
  await t.hear('What medicines have I shown you?');
  assert.equal(t.said[0].text, 'You showed me Spasmonil and Okacet.');
});

test('Not shown: a medicine never shown is said to be unseen', async () => {
  const t = await shown(spasmonil);
  await t.hear('When does crocin 500 expire?');
  assert.equal(t.said[0].text, 'I have not seen Crocin 500 in this session.');
});

test('Forgotten on start over', async () => {
  const t = await shown(spasmonil, okacet);
  await t.hear('start over');
  await t.hear('What medicines have I shown you?');
  assert.equal(t.said.at(-1).text, 'You have not shown me any medicine yet.');
});

test('the count of an earlier medicine, if it was counted', async () => {
  const t = setup({ readings: [spasmonil, okacet], counts: [{ count: 6 }, null] });
  await t.hear('What is this tablet?');
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear('How many Spasmonil are left?');
  assert.match(t.said[0].text, /^This is about Spasmonil, which you showed earlier\. I can see 6 tablets\./, t.text());
});

test('Earlier medicine, with the model: the action names it, and its expiry comes from the shelf', async () => {
  const say = 'and the first one I showed you, is that still okay?';
  const decide = async (r) => (r.text === say ? { action: { name: 'read_medicine', args: { topic: 'expiry', medicine: 'Spasmonil' } } }
    : { action: { name: 'read_medicine', args: { topic: 'identify' } } });
  const t = setup({ readings: [spasmonil, okacet], agent: { decide } });
  await t.hear('What is this tablet?');
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear(say);
  assert.match(t.said[0].text, /^This is about Spasmonil, which you showed earlier\. The expiry is on November 2027\./, t.text());
  assert.deepEqual(t.agentRequests.filter((r) => r.mode === 'decide').at(-1).shelf, ['Spasmonil', 'Okacet']);
});
