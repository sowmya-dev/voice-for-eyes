// missing-key-banner: Key status (browser side) and Missing key banner.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup } from 'voai-core/testing.js';
import { BANNER_MS, KEY_OF, bannerText, createKeyBanner } from 'voai-core/keybanner.js';
import { getStatus } from '../js/io/api.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const strings = JSON.parse(read(import.meta.resolve('voai-core/strings.json')));
const NONE = { sarvam: false, google: false, roboflow: false, openrouter: false };
const ALL = { sarvam: true, google: true, roboflow: true, openrouter: true };

// A banner with a fake timer: every change it made, and its pending hide.
function banner(keys, countKey) {
  const changes = [];
  let pending = null;
  let cancelled = 0;
  const using = createKeyBanner({
    keys: () => keys,
    countKey: countKey && (() => countKey),
    timer: (ms, fn) => {
      pending = { ms, fn };
      return () => { cancelled += 1; pending = null; };
    },
    onChange: (operations) => changes.push(operations),
  });
  return {
    using, changes,
    last: () => changes.at(-1),
    pending: () => pending,
    cancelled: () => cancelled,
    expire: () => { const { fn } = pending; pending = null; fn(); },
  };
}

// One request through the assistant; the steps it reported go to a banner with the given keys.
async function request(text, keys) {
  const s = setup();
  await s.hear(text);
  const b = banner(keys);
  s.used.forEach(b.using);
  return { s, b, shown: b.last() ? bannerText(b.last(), strings.en, 'en-IN') : null };
}

test('Server unreachable: no key is known, so none is missing and no banner shows', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  try {
    const status = await getStatus();
    assert.deepEqual(status.keys, {});
    const b = banner(status.keys);
    for (const operation of Object.keys(KEY_OF)) b.using(operation);
    assert.deepEqual(b.changes, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('Label read without the Vision key: label reading is named for 5 seconds and the label is read on the device', async () => {
  const { s, b, shown } = await request('what is this medicine', { ...ALL, google: false });
  assert.equal(shown, 'Key not set to perform label reading.');
  assert.equal(b.pending().ms, BANNER_MS);
  assert.equal(BANNER_MS, 5000);
  assert.match(s.text(), /Dolo 650/);
});

test('Count without the Roboflow key: tablet counting is named and the app answers as when it cannot count', async () => {
  const { s, shown } = await request('how many tablets are left', { ...ALL, roboflow: false });
  assert.equal(shown, 'Key not set to perform tablet counting.');
  assert.match(s.text(), /I can't count the tablets/);
});

test('Surroundings without the cloud key: describing surroundings is named and the offline sentence is spoken', async () => {
  const { s, shown } = await request('what is around me', { ...ALL, openrouter: false });
  assert.equal(shown, 'Key not set to perform describing surroundings.');
  assert.equal(s.cloudCalls.length, 0);
  assert.match(s.text(), /I can't describe surroundings offline/);
});

test('General question without the cloud key: general questions is named and the offline sentence is spoken', async () => {
  const { s, shown } = await request('who is Gandhi', { ...ALL, openrouter: false });
  assert.equal(shown, 'Key not set to perform general questions.');
  assert.equal(s.cloudCalls.length, 0);
  assert.match(s.text(), /I can't answer that right now/);
});

test('Microphone without the speech key: voice input is named, and the tap still asks the default question', () => {
  const b = banner({ ...ALL, sarvam: false });
  b.using('voice_input');
  assert.equal(bannerText(b.last(), strings.en, 'en-IN'), 'Key not set to perform voice input.');
  const app = read('../js/app.js');
  assert.match(app, /if \(key === 'mic'\) \{\s*stepUsed\('voice_input'\);/);
  assert.match(app, /return hear\(\{ text: strings\[view\.lang\]\.defaultQuestion \}\);/, 'the tap still asks the default question');
});

test('Request without the speech key: understanding and spoken replies are named, the keyword rules answer', async () => {
  const { s, shown } = await request('what is this medicine', { ...ALL, sarvam: false });
  assert.equal(shown, 'Key not set to perform understanding your question and spoken replies.');
  assert.equal(s.agentRequests.length, 0, 'no model without the key');
  assert.match(s.text(), /This is Dolo 650/);
});

test('Several steps in one request: one banner names them all', async () => {
  const { b, shown } = await request('what is this medicine', NONE);
  assert.equal(shown, 'Key not set to perform understanding your question, label reading and spoken replies.');
  assert.ok(b.pending(), 'one banner, one pending hide');
});

test('Step while the banner shows: the step is added once and the 5 seconds start again', () => {
  const b = banner(NONE);
  b.using('label_reading');
  b.using('spoken_replies');
  b.using('label_reading');
  assert.deepEqual(b.last(), ['label_reading', 'spoken_replies']);
  assert.equal(b.cancelled(), 2, 'each step restarts the timer');
  assert.equal(b.pending().ms, BANNER_MS);
  b.expire();
  assert.equal(b.last(), null, 'hidden after 5 seconds');
  b.using('tablet_counting');
  assert.deepEqual(b.last(), ['tablet_counting'], 'a later banner starts afresh');
});

test('All keys set: no banner for any request', async () => {
  for (const text of ['what is this medicine', 'how many tablets are left', 'what is around me', 'who is Gandhi']) {
    const { s, b } = await request(text, ALL);
    assert.ok(s.used.length > 0, text);
    assert.deepEqual(b.changes, [], text);
  }
});

test('Screen reader: a polite status announces the banner, the app voice never says it, focus is untouched', async () => {
  const html = read('../index.html');
  assert.match(html, /<div id="keyStatus" class="sr-only" aria-live="polite" aria-atomic="true" role="status"><\/div>/);
  assert.match(html, /<div id="keyBanner" class="key-banner" aria-hidden="true"><\/div>/);
  const { s } = await request('what is this medicine', NONE);
  assert.doesNotMatch(s.text(), /Key not set/);
  const render = read('../js/ui/shell.js');
  const keyBanner = render.slice(render.indexOf('function keyBanner'));
  assert.doesNotMatch(keyBanner.slice(0, keyBanner.indexOf('\n  }')), /focus/);
  assert.match(read('../styles.css'), /\.key-banner \{[^}]*pointer-events: none;/);
});

test('Reduced motion: the banner appears and goes without sliding', () => {
  const css = read('../styles.css');
  assert.match(css, /\.key-banner \{[^}]*transition: transform/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.key-banner \{ transition: none; \}/);
});

test('Other language: the sentence and the operation names follow the current language', () => {
  assert.equal(bannerText(['label_reading', 'spoken_replies'], strings.hi, 'hi-IN'), 'लेबल पढ़ना और बोलकर जवाब के लिए की सेट नहीं है।');
  for (const lang of ['en', 'hi', 'te', 'kn']) {
    assert.match(strings[lang].keyBanner, /\{operations\}/, lang);
    const text = bannerText(Object.keys(KEY_OF), strings[lang], `${lang}-IN`);
    assert.doesNotMatch(text, /undefined|\{operations\}/, lang);
  }
});

test('Count key follows the detector: the vision model needs the OpenRouter key, not the Roboflow one', () => {
  const b = banner({ ...ALL, roboflow: false, openrouter: false }, 'openrouter');
  b.using('tablet_counting');
  assert.deepEqual(b.last(), ['tablet_counting']);
  const c = banner({ ...ALL, roboflow: false }, 'openrouter');
  c.using('tablet_counting');
  assert.equal(c.changes.length, 0, 'the Roboflow key is not needed');
  const d = banner({ ...ALL, roboflow: false });
  d.using('tablet_counting');
  assert.deepEqual(d.last(), ['tablet_counting'], 'no countKey: Roboflow, as before');
});
