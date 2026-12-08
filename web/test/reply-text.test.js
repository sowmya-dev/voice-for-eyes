// Reply text for the seven languages added after English, Hindi, Telugu and Kannada (language-support, decision 10).
// It is not reviewed by native speakers; these tests only keep every table complete and its slots intact.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TEMPLATES } from '../js/core/templates.js';
import { REGISTRY } from '../js/core/language.js';

const slots = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

for (const lang of ['bn', 'gu', 'ml', 'mr', 'od', 'pa', 'ta']) {
  test(`${lang}: every sentence of the English table, with the same slots, and the registry marks it templated`, () => {
    const table = TEMPLATES[lang];
    assert.deepEqual(Object.keys(table).sort(), Object.keys(TEMPLATES.en).sort());
    for (const [id, text] of Object.entries(table)) {
      assert.ok(text.trim(), `${lang} ${id} is empty`);
      assert.deepEqual(slots(text), slots(TEMPLATES.en[id]), `${lang} ${id}`);
    }
    assert.equal(REGISTRY[lang].templated, true);
  });
}
