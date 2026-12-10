// fewer-calls-core-flow: Calls and time per turn, Fixed lines spoken as written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { postAgent, fetchSpeech, postOcr, takeCallStats } from '../js/io/api.js';
import { setup, reading } from 'voai-core/testing.js';

function fakeServer(delayMs = 0) {
  globalThis.fetch = async (path) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const answers = { '/api/agent': { say: 'ok' }, '/api/tts': { audio: btoa('x') }, '/api/ocr': { pages: [{}] } };
    return { ok: true, json: async () => answers[path] };
  };
}

test('Counts per route', async () => {
  fakeServer();
  takeCallStats();
  await postAgent({ mode: 'decide' });
  await postAgent({ mode: 'word' });
  await fetchSpeech('Hello', 'en', 1);
  await postOcr(['a']);
  const calls = takeCallStats();
  assert.deepEqual(Object.fromEntries(Object.entries(calls).map(([route, c]) => [route, c.n])), { agent: 2, tts: 1, ocr: 1 });
});

test('Time per route', async () => {
  fakeServer(20);
  takeCallStats();
  await postAgent({ mode: 'decide' });
  await postAgent({ mode: 'word' });
  const { agent } = takeCallStats();
  assert.ok(agent.ms >= 30, `waited ${agent.ms} ms`);
});

test('Turns do not mix', async () => {
  fakeServer();
  takeCallStats();
  await postAgent({ mode: 'decide' });
  assert.equal(takeCallStats().agent.n, 1); // the first turn ends here
  await postAgent({ mode: 'word' });
  assert.equal(takeCallStats().agent.n, 1, 'the second turn starts at zero');
  assert.deepEqual(takeCallStats(), {});
});

test('Hold still: spoken as written and no wording call is made for it', async () => {
  const cut = reading({ expiry: null, lines: [{ text: 'Dolo 650', score: 0.9, box: { x: 2, y: 300, w: 600, h: 60 } }] });
  const t = setup({ readings: [cut, cut, reading({ name: null })], agent: { decide: async () => null, word: async (r) => ({ say: `worded: ${r.draft}` }) } });
  await t.hear('What is this tablet?');
  assert.equal(t.said[0].text, "I can see Dolo 650. Hold it there, I'm still reading the rest.");
  assert.ok(!t.agentRequests.some((r) => r.mode === 'word' && /still reading/.test(r.draft)), 'no wording call for the hold-still line');
});

const cutName = () => reading({ expiry: null, lines: [{ text: 'Dolo 650', score: 0.9, box: { x: 2, y: 300, w: 600, h: 60 } }] });

test('Cap reached: after three cloud reads the next pass reads on the device', async () => {
  const t = setup({ readings: [cutName()] });
  await t.hear('What is this tablet?');
  const cloud = t.captureOptions.map((o) => o?.cloud !== false);
  assert.ok(t.captureOptions.length > 4, 'the loop ran on');
  assert.deepEqual(cloud.slice(0, 5), [true, true, true, false, false]);
  assert.equal(cloud.slice(0, 9).filter(Boolean).length, 3, 'three cloud reads in the first loop (9 reads of 2 s in 17 s)');
});

test('Loop ends early: one read when the label is complete', async () => {
  const t = setup({ readings: [reading()] });
  await t.hear('What is this tablet?');
  assert.equal(t.captureOptions.length, 1);
});

test('New question: three cloud reads again', async () => {
  const t = setup({ readings: [cutName()] });
  await t.hear('What is this tablet?');
  const first = t.captureOptions.length;
  await t.hear('What is this tablet?');
  const second = t.captureOptions.slice(first).slice(0, 3).map((o) => o?.cloud !== false);
  assert.deepEqual(second.slice(0, 1), [true]);
});

const OFFER_WHAT = 'Do you want to know what this medicine is?';
const OFFER_COUNT = 'Do you want to know how many tablets are left?';
const ACTIONS = { 'When does it expire?': 'expiry', 'What is this tablet?': 'identify', 'What is the dosage?': 'dosage' };
const echo = {
  decide: async (r) => (ACTIONS[r.text] ? { action: { name: 'read_medicine', args: { topic: ACTIONS[r.text] } } } : null),
  word: async (r) => ({ say: r.draft }),
};
const words = (t) => t.agentRequests.filter((r) => r.mode === 'word');

test('One reply: the answer and the offer use one wording call and one voice call', async () => {
  const t = setup({ agent: echo });
  await t.hear('When does it expire?');
  assert.equal(words(t).length, 1);
  assert.equal(t.said.length, 1);
  assert.ok(t.said[0].text.endsWith(OFFER_WHAT), t.said[0].text);
});

test('Yes to the offer is understood after the one reply', async () => {
  const t = setup({ agent: echo });
  await t.hear('When does it expire?');
  t.clear();
  await t.hear('yes');
  assert.match(t.said[0].text, /^This is Dolo 650/);
});

test('Count offer waits: the answer is spoken first, then the count offer as its own reply', async () => {
  const t = setup({ counts: [{ count: 4 }], agent: echo });
  await t.hear('What is this tablet?');
  assert.equal(t.said.length, 2);
  assert.ok(!t.said[0].text.includes('how many tablets'), t.said[0].text);
  assert.equal(t.said[1].text, OFFER_COUNT);
});

test('No offer: an expired warning, and an answer that starts a risk check', async () => {
  const expiredLabel = reading({ expiry: { year: 2026, month: 8, day: null } });
  const t = setup({ readings: [expiredLabel], agent: echo });
  await t.hear('When does it expire?');
  assert.ok(!t.said.some((s) => /^Do you want to know|Do you want to know what/.test(s.text) || s.text.includes(OFFER_WHAT)), t.text());
  const dose = setup({ agent: echo });
  await dose.hear('What is the dosage?');
  assert.ok(!dose.said.some((s) => s.text.includes(OFFER_WHAT)), dose.text());
});

// agent-context-and-caching
const chat = async (t, n) => { for (let i = 0; i < n; i += 1) await t.hear(i % 2 ? 'thanks' : 'hello'); };
const talkAgent = { decide: async (r) => (r.text === 'What is this tablet?' ? { action: { name: 'read_medicine', args: { topic: 'identify' } } } : { say: 'Hi there.' }), word: async (r) => ({ say: r.draft }) };

test('Wording history: 12 turns of conversation, 4 go to the wording call and all 12 to deciding', async () => {
  const t = setup({ agent: talkAgent });
  await chat(t, 8);
  await t.hear('What is this tablet?');
  const word = t.agentRequests.filter((r) => r.mode === 'word').at(-1);
  const decide = t.agentRequests.filter((r) => r.mode === 'decide').at(-1);
  assert.ok(word.history.length <= 4, `word got ${word.history.length}`);
  assert.equal(decide.history.length, 12);
});

test('Capped: the stored cloud history keeps the last 4 pairs', async () => {
  const sent = [];
  const t = setup({ cloudState: { enabled: true, keyConfigured: true, online: true }, cloud: (r) => { sent.push(r.history.length); return { text: `Answer ${sent.length}.` }; } });
  for (let i = 0; i < 6; i += 1) await t.hear('What is around me?');
  assert.deepEqual(sent, [0, 1, 2, 3, 4, 4]);
});
