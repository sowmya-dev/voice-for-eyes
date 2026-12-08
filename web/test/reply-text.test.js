// Reply text for the seven languages added after English, Hindi, Telugu and Kannada (language-support, decision 10).
// It is not reviewed by native speakers; these tests only keep every table complete and its slots intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES, loadReplyText } from '../js/core/templates.js';
import { REGISTRY } from '../js/core/language.js';

const slots = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

for (const lang of ['bn', 'gu', 'ml', 'mr', 'od', 'pa', 'ta']) {
  test(`${lang}: every sentence of the English table, with the same slots, and the registry marks it templated`, async () => {
    await loadReplyText(lang);
    const table = TEMPLATES[lang];
    assert.deepEqual(Object.keys(table).sort(), Object.keys(TEMPLATES.en).sort());
    for (const [id, text] of Object.entries(table)) {
      assert.ok(text.trim(), `${lang} ${id} is empty`);
      assert.deepEqual(slots(text), slots(TEMPLATES.en[id]), `${lang} ${id}`);
    }
    assert.equal(REGISTRY[lang].templated, true);
  });
}

test('Reply text of the later languages is not loaded until it is needed, and loading it twice is harmless', async () => {
  const { TEMPLATES: fresh, loadReplyText: load } = await import('../js/core/templates.js?fresh');
  assert.equal(fresh.ta, undefined);
  await load('ta');
  await load('ta');
  assert.ok(fresh.ta['warn.expired']);
  await load('xx'); // unknown: ignored
  assert.equal(fresh.xx, undefined);
});

test('A language whose text is not loaded is answered in English, and loading it later fixes the next reply', async () => {
  const { render, loadReplyText: load } = await import('../js/core/templates.js?fallback');
  const english = render({ id: 'warn.expired' }, 'en');
  assert.equal(render({ id: 'warn.expired' }, 'ta'), english);
  await load('ta');
  assert.notEqual(render({ id: 'warn.expired' }, 'ta'), english);
});
