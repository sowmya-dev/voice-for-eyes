// The conversation agent: Sarvam's model understands, acts and words replies, while the facts and the safety
// sentences stay with the label and the rules. The model is faked; its replies follow the two live calls of
// 2026-11-29 (openspec/changes/conversational-agent/design.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, reading, expired, noExpiry } from './helpers.js';
import { keepsFacts, safeChat, numbers, fromAction } from '../js/core/agent.js';
import { route } from '../js/core/intent.js';

const act = (name, args) => ({ action: { name, args } });
const talk = (say) => ({ say });
// A fake model that maps what was said to a reply.
const model = (replies, word) => ({ decide: async (r) => replies[r.text] ?? null, ...(word ? { word } : {}) });
const decides = (t) => t.agentRequests.filter((r) => r.mode === 'decide');
const OFFER = 'Do you want to know what this medicine is?';
const worded = (t) => t.agentRequests.filter((r) => r.mode === 'word');
const WARNING = 'Warning: this has expired. Please do not take it.';

// ---------- understood by the model ----------
test('Mixed language: "ee tablet expiry eppudu?" looks up the expiry, in Telugu', async () => {
  const t = setup({ agent: model({ 'ee tablet expiry eppudu?': act('read_medicine', { topic: 'expiry' }) }) });
  await t.hear('ee tablet expiry eppudu?', { sttLang: 'te-IN', probability: 1 });
  assert.equal(t.view().lang, 'te');
  assert.equal(t.said[0].lang, 'te');
  assert.match(t.said[0].text, /2027/, t.text());
  assert.equal(decides(t)[0].lang, 'te', 'the model is told the session language');
});

test('Follow-up in context: the model sees the last turns and the expiry comes from memory', async () => {
  const t = setup({ agent: model({ 'what is this tablet': act('read_medicine', { topic: 'identify' }), 'and how long is it good for?': act('read_medicine', { topic: 'expiry' }) }) });
  await t.hear('what is this tablet');
  const reads = t.captures();
  t.clear();
  await t.hear('and how long is it good for?');
  const history = decides(t)[1].history.map((h) => `${h.role}: ${h.text}`);
  assert.deepEqual(history.slice(0, 2), ['user: what is this tablet', `assistant: ${t.views.find((v) => /^This is Dolo 650/.test(v.spoken)).spoken}`]);
  assert.match(t.said[0].text, /^The expiry is on February 2027\./);
  assert.equal(t.captures(), reads + 1, 'one look, then memory');
});

test('Asks back: an unclear request gets a short question, and nothing is read', async () => {
  const t = setup({ agent: model({ 'tell me about it': talk('Would you like to know what it is, or when it expires?') }) });
  await t.hear('tell me about it');
  assert.deepEqual(t.said.map((s) => s.text), ['Would you like to know what it is, or when it expires?']);
  assert.equal(t.captures(), 0);
});

// ---------- actions chosen by the model ----------
test('Action from free speech: the expired warning still comes first, word for word', async () => {
  const say = 'can you check if this one is still okay to use?';
  const t = setup({ readings: [expired()], agent: model({ [say]: act('read_medicine', { topic: 'expiry' }) }, async (r) => ({ say: r.draft.replace('The expiry is on', 'It expired back in') })) });
  await t.hear(say);
  assert.ok(t.said[0].text.startsWith(WARNING), t.said[0].text);
  assert.match(t.said[0].text, /It expired back in August 2026/, 'the rest is in the model\'s words');
  assert.equal(t.view().screen, '4');
});

test('Command in a sentence: "let\'s begin again from the start" starts over', async () => {
  const t = setup({ agent: model({ 'what is this tablet': act('read_medicine', { topic: 'identify' }), "let's begin again from the start": act('app_command', { command: 'start_over' }) }) });
  await t.hear('what is this tablet');
  assert.ok(t.assistant.memorySize() > 0);
  await t.hear("let's begin again from the start");
  assert.equal(t.view().screen, '1');
  assert.equal(t.assistant.memorySize(), 0);
});

test('Language asked for: the session switches to Hindi', async () => {
  const t = setup({ agent: model({ 'can you talk to me in Hindi?': act('set_language', { language: 'hi' }) }) });
  await t.hear('can you talk to me in Hindi?');
  assert.equal(t.view().lang, 'hi');
  assert.deepEqual(t.speechLanguages.at(-1), 'hi');
});

test('Unknown action: the keyword rules handle the utterance', async () => {
  const t = setup({ agent: model({ 'What is this tablet?': act('dance', {}) }) });
  await t.hear('What is this tablet?');
  assert.match(t.said[0].text, /^This is Dolo 650/);
  assert.equal(fromAction(act('read_medicine', { topic: 'prescribe' }).action), null);
});

// ---------- natural replies around fixed facts ----------
test('Natural expiry answer: the model words it, keeping the date and the months', async () => {
  const t = setup({ readings: [reading({ expiry: { year: 2027, month: 4, day: null } })], agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }) },
    async () => ({ say: 'Good news, it is fine. The expiry is on April 2027, so it is good for about 5 more months. Do you want to know what this medicine is?' })) });
  await t.hear('When does it expire?');
  assert.equal(t.said[0].text, 'Good news, it is fine. The expiry is on April 2027, so it is good for about 5 more months. Do you want to know what this medicine is?');
  assert.equal(worded(t)[0].draft, 'The expiry is on April 2027. It is good for about 5 more months. Do you want to know what this medicine is?');
  assert.deepEqual(worded(t)[0].mustSay, [OFFER], 'the offer is kept word for word');
  assert.equal(t.view().spoken.startsWith('Good news'), true, 'the screen shows what was said');
});

test('Warning word for word: a reply that drops or moves the warning is not spoken', async () => {
  for (const change of [(d) => d.replace(' Please do not take it.', ''), (d) => `${d.replace(`${WARNING} `, '')} ${WARNING}`]) {
    const t = setup({ readings: [expired()], agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }) }, async (r) => ({ say: change(r.draft) })) });
    await t.hear('When does it expire?');
    assert.ok(t.said[0].text.startsWith(WARNING), t.said[0].text);
    assert.equal(t.said[0].text, worded(t)[0].draft, 'the draft is spoken instead');
    assert.deepEqual(worded(t)[0].mustSay, [WARNING]);
  }
});

test('Dosage word for word: dosage answers and the risk question are never sent to be worded', async () => {
  const t = setup({ readings: [reading({ dosage: 'One tablet twice a day' })], agent: model({ 'how much should I take': act('read_medicine', { topic: 'dosage' }) }) });
  await t.hear('how much should I take');
  assert.match(t.text(), /The label says: One tablet twice a day\./);
  assert.match(t.text(), /Do you understand the risk\?/);
  assert.equal(worded(t).length, 0);
});

test('Safety answers are never worded, even the parts that are not safety sentences', async () => {
  const t = setup({ counts: [{ count: 4 }], agent: model({ 'can I take one more': act('read_medicine', { topic: 'took_more' }) }, async () => ({ say: 'Sure, go ahead.' })) });
  await t.hear('can I take one more');
  assert.match(t.said[0].text, /I can't advise how many to take\. Please consult a doctor\./);
  assert.doesNotMatch(t.text(), /go ahead/);
  assert.equal(worded(t).length, 0);
});

test('A safety sentence that is not first may not be dropped either', async () => {
  const t = setup({ agent: model({ 'What is this tablet?': act('read_medicine', { topic: 'identify' }) }, async (r) => ({ say: r.draft.replace(' Please confirm with a doctor or pharmacist before taking it.', '') })) });
  await t.hear('What is this tablet?');
  assert.match(t.said[0].text, /Please confirm with a doctor or pharmacist before taking it\.$/);
});

test('Expiry not found: said as not found, never as unreadable', async () => {
  const t = setup({ readings: [noExpiry()], agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }) }) });
  await t.hear('When does it expire?');
  assert.match(t.text(), /The expiry date is not found\./);
  assert.doesNotMatch(t.text(), /can't read the expiry|can't read this/);
});

// ---------- conversation like a person ----------
test('Acknowledged: "artham ayyindi" gets a natural reply, with no label read and no "couldn\'t hear"', async () => {
  const reply = 'పర్వాలేదు! ఇంకేదైనా సహాయం కావాలంటే చెప్పండి.';
  const t = setup({ agent: model({ 'What is this tablet?': act('read_medicine', { topic: 'identify' }), 'artham ayyindi': talk(reply) }) });
  await t.hear('What is this tablet?');
  const reads = t.captures();
  t.clear();
  await t.hear('artham ayyindi');
  assert.deepEqual(t.said.map((s) => s.text), [reply]);
  assert.equal(t.captures(), reads);
});

test('Small talk: "hello, how are you?" is answered like a person, without the camera', async () => {
  const reply = "Hello! I'm doing well, thank you. Show me a medicine and I can tell you what it is or when it expires.";
  const t = setup({ agent: model({ 'hello, how are you?': talk(reply) }) });
  await t.hear('hello, how are you?');
  assert.deepEqual(t.said.map((s) => s.text), [reply]);
  assert.equal(t.captures(), 0);
});

test('Agreeing to an offer: "sare" is taken as yes, and the model is told what was offered', async () => {
  const t = setup({ agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }), sare: act('answer_question', { answer: 'yes' }) }) });
  await t.hear('When does it expire?');
  assert.ok(t.said.at(-1).text.endsWith('Do you want to know what this medicine is?'));
  t.clear();
  await t.hear('sare');
  assert.match(t.said[0].text, /^This is Dolo 650/);
  assert.deepEqual([decides(t)[1].waitingFor, decides(t)[1].offer], ['offer', 'all']);
});

test('Understood after an offer: acknowledged, and the offer is closed', async () => {
  const t = setup({ agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }), understood: talk('Great, glad that helped.') }) });
  await t.hear('When does it expire?');
  await t.hear('understood');
  assert.equal(t.said.at(-1).text, 'Great, glad that helped.');
  t.clear();
  await t.hear('understood');
  assert.equal(decides(t).at(-1).waitingFor, null, 'nothing is waiting any more');
});

test('Understanding the risk: "artham ayyindi" confirms it and the warning is not repeated', async () => {
  const t = setup({ readings: [expired()], agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }), 'artham ayyindi': act('answer_question', { answer: 'yes' }) }) });
  await t.hear('When does it expire?');
  assert.match(t.said.at(-1).text, /Do you understand the risk\?/);
  t.clear();
  await t.hear('artham ayyindi');
  assert.equal(decides(t).at(-1).waitingFor, 'risk');
  assert.deepEqual(t.said.map((s) => s.text), ['Okay.']);
  assert.equal(t.view().screen, '1');
});

test('Talking while the strip is moved: the reply comes first, then the label is read again', async () => {
  const t = setup({ readings: [noExpiry()], agent: model({ 'What is this tablet?': act('read_medicine', { topic: 'identify' }), 'okay, thank you': talk("You're welcome! Take your time.") }) });
  let reads = 0;
  t.duringNextWait(async () => { reads = t.captures(); await t.hear('okay, thank you'); });
  await t.hear('What is this tablet?');
  assert.ok(reads > 0, 'a move was asked for');
  const thanks = t.said.findIndex((s) => s.text === "You're welcome! Take your time.");
  assert.ok(thanks >= 0, t.text());
  assert.equal(decides(t).at(-1).waitingFor, 'move_medicine');
  assert.ok(t.captures() > reads, 'read again after the reply');
  assert.ok(t.said.slice(thanks + 1).some((s) => /expiry date is not found/.test(s.text)), t.text());
});

test('Talk while the risk question waits: the warning is repeated, the chat is not spoken', async () => {
  const t = setup({ readings: [expired()], agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }), 'nice weather today': talk('It sure is!') }) });
  await t.hear('When does it expire?');
  t.clear();
  await t.hear('nice weather today');
  assert.match(t.said[0].text, /^Warning: this has expired/);
  assert.doesNotMatch(t.text(), /It sure is/);
});

test('Name unreadable: the name is said as unreadable, and the expiry is not called missing', async () => {
  const t = setup({ readings: [reading({ name: null })] });
  await t.hear('What is this tablet?');
  assert.match(t.text(), /I can't read the name\./);
  assert.doesNotMatch(t.text(), /expiry date is not found/);
});

// ---------- printed details and the mesh ----------
const priced = () => reading({ entries: [{ label: 'Batch No.', value: 'AT2408', kind: 'text' }, { label: 'M.R.P.', value: '210.00', kind: 'text' }] });

test('Printed detail: "how much does this strip cost?" calls the detail action and gives the printed M.R.P.', async () => {
  const say = 'how much does this strip cost?';
  const t = setup({ readings: [priced()], agent: model({ [say]: act('read_medicine', { topic: 'detail', detail: 'price' }) }) });
  await t.hear(say);
  assert.equal(t.said[0].text, 'The M.R.P. is 210.00. Do you want to know what this medicine is?');
  assert.deepEqual(fromAction(act('read_medicine', { topic: 'detail', detail: 'price' }).action), { intent: { name: 'identify', aspect: 'detail' }, detail: 'price' });
});

test('Answer from the mesh: the model may say a printed value the draft missed, but no number that is not printed', async () => {
  const ask = 'what does the strip charge';
  for (const [reply, spoken] of [['It costs 210.00, as printed. Do you want to know what this medicine is?', 'It costs 210.00, as printed. Do you want to know what this medicine is?'], ['It costs 300.', 'That is not found on the label. Do you want to know what this medicine is?']]) {
    const t = setup({ readings: [priced()], agent: model({ [ask]: act('read_medicine', { topic: 'detail', detail: 'charge' }) }, async (r) => {
      assert.ok(r.mesh.includes('M.R.P.: 210.00'));
      return { say: reply };
    }) });
    await t.hear(ask);
    assert.equal(t.said[0].text, spoken, reply);
  }
});

test('without the model, price and batch questions are answered from the entries', async () => {
  const t = setup({ readings: [priced()] });
  await t.hear('how much does it cost');
  assert.equal(t.said[0].text, 'The M.R.P. is 210.00. Do you want to know what this medicine is?');
});

// ---------- asking for the name ----------
test('Asked for the name, with the model: told what the medicine is after an expiry question', async () => {
  const t = setup({ agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }), 'What is the name of the tablet?': act('read_medicine', { topic: 'identify' }) }) });
  await t.hear('When does it expire?');
  t.clear();
  await t.hear('What is the name of the tablet?');
  assert.match(t.said[0].text, /^This is Dolo 650/);
});

test('Asked for the name, without the model: the keyword rules route it to identify, in each language', async () => {
  for (const said of ['What is the name of the tablet?', 'tablet ka naam kya hai', 'इस गोली का नाम क्या है', 'tablet peru enti', 'ee maatra peru enti', 'ಈ ಮಾತ್ರೆಯ ಹೆಸರು ಏನು', 'what is it called']) {
    assert.deepEqual(route(said), { name: 'identify', aspect: 'all' }, said);
  }
  for (const said of ['what is your name', 'my name is Ravi', 'what is the name of the capital of France']) assert.notEqual(route(said).name, 'identify', said);
  const t = setup();
  await t.hear('When does it expire?');
  t.clear();
  await t.hear('What is the name of the tablet?');
  assert.match(t.said[0].text, /^This is Dolo 650/);
});

// ---------- checked before it is spoken ----------
test('Made-up number or date: "February 2027" worded as "March 2027" is not spoken', async () => {
  for (const bad of ['The expiry is on March 2027. It is good for about 3 more months.', 'The expiry is on February 2027. It is good for about 4 more months.', 'Take 2 a day. The expiry is on February 2027. It is good for about 3 more months.']) {
    const t = setup({ agent: model({ 'When does it expire?': act('read_medicine', { topic: 'expiry' }) }, async () => ({ say: bad })) });
    await t.hear('When does it expire?');
    assert.equal(t.said[0].text, 'The expiry is on February 2027. It is good for about 3 more months. Do you want to know what this medicine is?', bad);
  }
});

test('Safety sentence changed: a reworded safety sentence is not spoken', () => {
  const draft = `${WARNING} The expiry is on August 2026. Please get a new one.`;
  assert.equal(keepsFacts(draft, 'Careful, this has expired, so please do not take it. It expired in August 2026. Please get a new one.', { mustSay: [WARNING], dates: ['August 2026'] }), false);
  assert.equal(keepsFacts(draft, `${WARNING} It ran out in August 2026, so please get a fresh strip.`, { mustSay: [WARNING], dates: ['August 2026'] }), true);
});

test('Medicine fact in small talk: not spoken, and the keyword rules take over', async () => {
  const t = setup({ agent: model({ 'What is this tablet?': act('read_medicine', { topic: 'identify' }), 'thanks so much': talk('You are welcome! Dolo is a good fever tablet, take 2 daily.') }) });
  await t.hear('What is this tablet?');
  t.clear();
  await t.hear('thanks so much');
  assert.doesNotMatch(t.text(), /Dolo is a good|take 2/);
  assert.equal(safeChat('Happy to help! Ask me anything.', 'thanks'), true);
  assert.equal(safeChat('It has 650 in it.', 'hello', null), false, 'a number the user did not say');
  assert.equal(safeChat('Dolo 650 is fine.', 'hello', 'Dolo 650'), false, 'the remembered name');
  assert.equal(safeChat('Dolo is a good choice for you.', 'hello', 'Dolo 650'), false, 'the name with no number');
  assert.equal(safeChat('The dose is one a day.', 'hello'), false, 'dosage talk');
  assert.deepEqual(numbers('౨౦౨౭ और २७'), [27, 2027], 'Indian digits count as numbers');
});

// ---------- rules when the model is unavailable ----------
test('Too slow or failing: the keyword rules and fixed sentences, and no wording on that turn', async () => {
  const t = setup({ agent: { decide: async () => null, word: async () => ({ say: 'should not be used' }) } });
  await t.hear('What is this tablet?');
  assert.match(t.said[0].text, /^This is Dolo 650/);
  assert.equal(worded(t).length, 0, 'the model is not asked again on the same turn');
  t.clear();
  await t.hear('understood');
  assert.equal(t.said[0].text, 'Okay.');
  assert.equal(decides(t).length, 2, 'the next utterance tries the model again');
});

test('No key: the model is never asked', async () => {
  const t = setup();
  await t.hear('What is this tablet?');
  assert.equal(t.agentRequests.length, 0);
});

// ---------- emergencies before the model ----------
test('Cannot breathe: the 108 instruction is given before, and without, the model', async () => {
  const t = setup({ agent: model({}) });
  await t.hear("I can't breathe");
  assert.match(t.said[0].text, /^If someone is with you, ask them to help you call 108 now\./);
  assert.equal(decides(t).length, 0);
  assert.equal(worded(t).length, 0, 'the instruction is word for word');
});

test('Missed by the keywords: the model\'s get help gives the help instruction', async () => {
  const say = 'naaku chaala kallu tirugutunnayi';
  const t = setup({ agent: model({ [say]: act('get_help', { kind: 'unwell' }) }) });
  await t.hear(say);
  assert.match(t.said[0].text, /^Please get help from someone nearby, and then contact a doctor\./);
});

// ---------- what goes to Sarvam ----------
test('No picture and no label fields: to understand, only the entry labels are sent, never their values', async () => {
  const entries = [{ label: 'Batch No.', value: 'AT2408', kind: 'text' }, { label: 'Expiry Date', value: 'JUL. 2026', kind: 'expiry', date: { year: 2026, month: 7, day: null } }];
  const t = setup({ readings: [reading({ entries })], agent: model({ 'What is this tablet?': act('read_medicine', { topic: 'identify' }), 'is it okay': talk('Sure, ask me anything.') }) });
  await t.hear('What is this tablet?');
  await t.hear('is it okay');
  const second = decides(t)[1];
  assert.deepEqual(Object.keys(second).sort(), ['entryLabels', 'history', 'labelRead', 'lang', 'mode', 'shelf', 'text', 'waitingFor']);
  assert.deepEqual(second.shelf, ['Dolo 650'], 'the names of the medicines shown');
  assert.equal(second.labelRead, true);
  assert.deepEqual(second.entryLabels, ['Batch No.', 'Expiry Date']);
  assert.doesNotMatch(JSON.stringify({ ...second, history: [] }), /AT2408|2026/, 'no values');
  assert.ok(worded(t).every((r) => r.mesh.includes('Batch No.: AT2408')), 'when wording, the mesh is given');
  for (const request of t.agentRequests) {
    const keys = Object.keys(request);
    assert.ok(!keys.some((k) => /image|jpeg|frame|reading|label$/i.test(k)), keys.join());
    assert.ok(request.history.length <= 12);
  }
});

// ---------- the keyword rules learn acknowledgements (voice-interaction) ----------
test('Acknowledged without the agent: "understood" or "sare" gets a short reply, not a label read', async () => {
  for (const said of ['understood', 'sare', 'okay thank you', 'artham ayyindi']) {
    const t = setup();
    await t.hear('What is this tablet?');
    const reads = t.captures();
    t.clear();
    await t.hear(said);
    assert.deepEqual(t.said.map((s) => s.text), ['Okay.'], said);
    assert.equal(t.captures(), reads, said);
  }
});

test('Without the agent: "artham ayyindi" confirms the risk, "hmm" does not; "sare" accepts an offer', async () => {
  const t = setup({ readings: [expired()] });
  await t.hear('When does it expire?');
  t.clear();
  await t.hear('artham ayyindi');
  assert.deepEqual(t.said.map((s) => s.text), ['Okay.']);
  const h = setup({ readings: [expired()] });
  await h.hear('When does it expire?');
  h.clear();
  await h.hear('hmm');
  assert.match(h.said[0].text, /^Warning: this has expired/, 'not a confirmation: the answer is repeated');
  const o = setup();
  await o.hear('When does it expire?');
  o.clear();
  await o.hear('sare');
  assert.match(o.said[0].text, /^This is Dolo 650/);
  const u = setup();
  await u.hear('When does it expire?');
  u.clear();
  await u.hear('understood');
  assert.equal(u.said[0].text, 'Okay.', 'a plain acknowledgement closes the offer');
});

test('Counting first, then asking for the name in other words: the agent is told no label was read, and the label flow runs', async () => {
  const t = setup({ counts: [{ count: 4 }], agent: model({ 'how many tablets are in here': act('read_medicine', { topic: 'count' }), 'and what do they call this one?': act('read_medicine', { topic: 'identify' }) }) });
  await t.hear('how many tablets are in here');
  assert.match(t.said[0].text, /I can see 4 tablets/);
  assert.equal(t.captures(), 0);
  await t.hear('and what do they call this one?');
  assert.equal(decides(t)[1].labelRead, false, 'a count is not a label read');
  assert.equal(t.captures(), 1, 'the label is read now');
  assert.ok(t.said.some((s) => /This is Dolo 650/.test(s.text)), t.text());
  await t.hear('is it okay');
  assert.equal(decides(t)[2].labelRead, true);
});
