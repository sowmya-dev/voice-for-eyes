// The user's VoAI dataset (2026-11-29): what Cloud Vision read from real carton photos, in fixtures/voai-cartons.json.
// Dates however they are printed, brand over the generic line, the per-strip count, and the second reader.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entriesOf, expiryOf, manufacturedOf, loneDateOf, findEntry } from '../js/core/entries.js';
import { extractFields, agree, packSize, withModelReading } from '../js/core/label.js';
import { readCloud } from '../js/io/vision.js';
import { setup, reading } from './helpers.js';

const cartons = JSON.parse(readFileSync(new URL('./fixtures/voai-cartons.json', import.meta.url), 'utf8'));
const d = (year, month, day = null) => ({ year, month, day });
const rows = (...lines) => lines.map((line) => ({ items: (Array.isArray(line) ? line : [line]).map((text) => ({ text })) }));
const read = (name) => { const lines = cartons[name].lines; return agree([extractFields(lines), extractFields(lines)]); };

// ---------- dates however printed (safety-rules) ----------
test('Values out of line with their labels: the stamped column is paired in order and by type', () => {
  const r = read('name_mfg_exp_misaligned'); // "03/2027" sits beside the Hindi line, "120.00" beside "Exp. Date"
  assert.deepEqual([r.expiry, r.manufactured], [d(2027, 3), d(2025, 4)]);
  assert.equal(findEntry(r.entries, 'price')?.value, '120.00');
  assert.match(findEntry(r.entries, 'batch number')?.value ?? '', /^DEMT.250858B$/);
  const side = read('two_dates_up_down_mfg_exp_labels_on_side'); // labels in an orange side column
  assert.deepEqual([side.expiry, side.manufactured], [d(2028, 6), d(2026, 7)], 'the Mfg date is never the expiry');
  assert.equal(findEntry(side.entries, 'batch number')?.value, 'EQI02AAB');
});

test('Two dates without labels: the later is the expiry, side by side or one above the other', () => {
  for (const layout of [rows(['04/2025', '03/2027']), rows('04/2025', '03/2027'), rows('03/2027', '04/2025')]) {
    const entries = entriesOf(layout);
    assert.deepEqual([expiryOf(entries), manufacturedOf(entries)], [d(2027, 3), d(2025, 4)], JSON.stringify(layout));
  }
});

test('One date without a label: kept as a printed date, never the expiry', () => {
  const entries = entriesOf(rows('Store below 30C', '03/2027'));
  assert.equal(expiryOf(entries), null);
  assert.deepEqual(loneDateOf(entries), d(2027, 3));
});

test('Dates that contradict: an expiry not after its manufacturing date gives neither', () => {
  const entries = entriesOf(rows('MFG 03/2027', 'EXP 04/2025'));
  assert.deepEqual([expiryOf(entries), manufacturedOf(entries)], [null, null]);
});

test('MFD and EXP stamped up and down, and the full form "EXPIRY DATE"', () => {
  assert.deepEqual([read('name_with_MFD_EXP_up_down').expiry, read('name_with_MFD_EXP_up_down').manufactured], [d(2029, 1), d(2026, 2)]);
  assert.deepEqual([read('name_with_MFD_expiry_full_form').expiry, read('name_with_MFD_expiry_full_form').manufactured], [d(2027, 11), d(2024, 12)]);
});

// ---------- medicine-label-reading ----------
test('Label and value run together: "B. NO. 6N40070", "RS. 74. 77", "B.No.GST41114"', () => {
  const up = read('name_with_MFD_EXP_up_down');
  assert.equal(findEntry(up.entries, 'batch number')?.value, '6N40070');
  assert.equal(findEntry(up.entries, 'price')?.value, '74.77');
  assert.equal(findEntry(read('name_with_MFD_expiry_full_form').entries, 'batch number')?.value, 'GST41114');
});

test('Brand, not the generic line: Spasmonil and Siloswift, with their generic lines as the composition', () => {
  const spasmonil = read('name_chemrical_composition_count_4');
  assert.equal(spasmonil.name, 'Spasmonil');
  assert.equal(spasmonil.composition, 'Dicyclomine Hydrochloride and Paracetamol Tablets');
  const siloswift = read('name_with_count_1');
  assert.equal(siloswift.name, 'Siloswift D8');
  assert.equal(siloswift.composition, 'Silodosin 8 mg and Dutasteride 0.5 mg Capsules', 'joined across two lines');
});

test('Pack size in three parts: the last number is the count in one strip', () => {
  assert.equal(packSize('20 x 7 x 10 Tablets'), 10);
  assert.equal(packSize('10 x 5 x 10 Tablets'), 10);
  assert.equal(packSize('20 x 6 Tablets'), 6);
  assert.equal(read('name_with_count_3').packCount, 10);
});

// ---------- the cleaned copy (platform-and-privacy) ----------
test('Blurred carton: the raw frame and the cleaned copy agree on March 2029, and a price they read differently is not used', async () => {
  const blurred = cartons.blurred_raw_and_cleaned;
  const frames = [{ width: blurred.frameWidth, height: 1, data: new Uint8ClampedArray(4) }];
  const { reading: r, lines } = await readCloud(frames, [0], async () => blurred.pages, async () => 'x', { kind: 'enhanced' });
  assert.deepEqual(r.expiry, d(2029, 3));
  assert.equal(findEntry(r.entries, 'price'), null, '20.10 against 20.16');
  // The model paired "MAR,29" with "Mfg. Date"; it may not make the expiry its own manufacturing date.
  const merged = withModelReading(r, blurred.model, lines);
  assert.deepEqual([merged.expiry, merged.manufactured], [d(2029, 3), null]);
});

// ---------- the second reader (label-image-processing) ----------
const misaligned = cartons.name_mfg_exp_misaligned.lines;
const bare = (over = {}) => ({ ...agree([extractFields([]), extractFields([])]), ...over });

test('Misaligned values understood: an expiry the rules did not pair is taken from the model, as it is in the text', () => {
  const model = { name: null, generic: null, packPerStrip: 10, entries: [{ label: 'Exp. Date', value: '03/2027' }] };
  assert.deepEqual(withModelReading(bare(), model, [misaligned, misaligned]).expiry, d(2027, 3));
  const price = { ...model, entries: [{ label: 'Exp. Date', value: '120.00' }] };
  assert.equal(withModelReading(bare(), price, [misaligned]).expiry, null, 'an amount is never a date');
});

test('Value not in the text: dropped', () => {
  const model = { name: 'Zyxin', generic: null, packPerStrip: 30, entries: [{ label: 'Batch No.', value: 'ZZ9999' }, { label: 'Exp. Date', value: '05/2031' }] };
  const merged = withModelReading(bare(), model, [misaligned]);
  assert.equal(merged.expiry, null);
  assert.equal(merged.name, null);
  assert.equal(merged.packCount, null);
  assert.ok(!merged.entries.some((e) => e.value === 'ZZ9999'));
});

test('Readers disagree on the expiry: none is accepted', () => {
  const r = read('two_dates_up_down_mfg_exp_labels_on_side');
  const model = { name: null, generic: null, packPerStrip: null, entries: [{ label: 'Expiry Date', value: '07/2026' }] };
  assert.equal(withModelReading(r, model, [cartons.two_dates_up_down_mfg_exp_labels_on_side.lines]).expiry, null);
});

test('No model: the rules alone, and the model only fills a name the rules did not find, from large letters', () => {
  const r = read('name_mfg_exp_misaligned');
  assert.equal(withModelReading(r, null, [misaligned]), r);
  const small = { name: 'KAVERI MEDICOS', generic: null, packPerStrip: null, entries: [] };
  assert.equal(withModelReading(bare(), small, [misaligned]).name, null, 'a maker in small print is not the medicine');
});

test('the app asks the second reader once per text and uses its expiry when the rules found none', async () => {
  const lines = misaligned.map((l) => ({ ...l }));
  const label = async () => ({ label: { name: null, generic: null, packPerStrip: null, entries: [{ label: 'Exp. Date', value: '03/2027' }] } });
  const decide = async () => ({ action: { name: 'read_medicine', args: { topic: 'expiry' } } });
  const t = setup({ readings: [reading({ name: 'Kavmed', expiry: null, labelId: null, lines, entries: [] })], agent: { decide, label } });
  await t.hear('When does it expire?');
  assert.match(t.said[0].text, /^The expiry is on March 2027\./, t.text());
  assert.equal(t.agentRequests.filter((r) => r.mode === 'label').length, 1, 'the same text is read by the model once');
});

// ---------- the expiry answer (expiry-soon-warning) ----------
test('Lone date: said, with no claim that it is the expiry', async () => {
  const lone = reading({ expiry: null, entries: [{ label: 'Date', value: '03/2027', kind: 'date', date: d(2027, 3) }] });
  const t = setup({ readings: [lone, lone, lone, lone, lone, lone, lone, lone, lone, lone] });
  await t.hear('When does it expire?');
  assert.ok(t.said.some((s) => /The expiry date is not found\. March 2027 is printed, but no label says it is the expiry\./.test(s.text)), t.text());
});
