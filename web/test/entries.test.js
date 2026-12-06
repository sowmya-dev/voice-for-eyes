// Every printed entry is gathered into a mesh of label and value; every date is read with its label; the expiry
// comes only from an EXP word. fixtures/azithral-ocr.json is what Cloud Vision read on 2026-11-29 from the user's
// photo of an Azithral 500 strip ("Mfg Date AUG. 2024", "Expiry Date JUL. 2026"), where the expiry had been missed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { entriesOf, expiryOf, findEntry } from '../js/core/entries.js';
import { extractFields, agree, mergeReading, toRows } from '../js/core/label.js';
import { setup, reading } from './helpers.js';

const azithral = JSON.parse(readFileSync(new URL('./fixtures/azithral-ocr.json', import.meta.url), 'utf8'));
const d = (year, month, day = null) => ({ year, month, day });
const rows = (...lines) => lines.map((line) => ({ items: (Array.isArray(line) ? line : [line]).map((text) => ({ text })) }));
const valueOf = (entries, label) => entries.find((e) => e.label === label)?.value;

// ---------- the user's photo ----------
test('Expiry Date label: the Azithral strip gives July 2026 as the expiry and August 2024 as the manufacturing date', () => {
  const copy = extractFields(azithral.lines);
  assert.deepEqual(copy.expiry, d(2026, 7));
  assert.deepEqual(copy.manufactured, d(2024, 8));
  const reading = agree([copy, extractFields(azithral.lines)]); // two copies, as the camera gives
  assert.deepEqual(reading.expiry, d(2026, 7));
  assert.deepEqual(reading.manufactured, d(2024, 8));
  for (const [label, value] of [['Batch No.', /^AT2408$/], ['Mfg Date', /^AUG\. 2024$/], ['Expiry Date', /^JUL\.? 2026$/], ['MRP', /^210\.00$/], ['Colour', /^Titanium Dioxide IP$/], ['Mig Lic. No.', /^M\/667\/2015$/]]) {
    assert.match(valueOf(reading.entries, label) ?? '', value, label);
  }
  assert.ok(!reading.entries.some((e) => ['Excipients', 'Azithromycin'].includes(e.label)), 'no label takes a value from across the carton');
  assert.ok(!reading.entries.some((e) => /Pecatio|Azithromycin$/.test(e.label)), 'no sideways or stray pairings');
});

// ---------- how labels and values are printed ----------
test('Columns without colons: a label and its value side by side', () => {
  assert.equal(valueOf(entriesOf(rows(['Batch No.', 'AT2408'])), 'Batch No.'), 'AT2408');
});

test('Label above its value: "Expiry Date:" on one line, "JUL. 2026" below it', () => {
  const entries = entriesOf(rows('Expiry Date:', 'JUL. 2026'));
  assert.deepEqual(entries, [{ label: 'Expiry Date', value: 'JUL. 2026', kind: 'expiry', date: d(2026, 7) }]);
});

test('Labels in one column, dates in the next: MFG. and EXP. under each other', () => {
  const entries = entriesOf(rows('MFG.', 'EXP.', '08/2024', '07/2026'));
  assert.deepEqual(expiryOf(entries), d(2026, 7));
  assert.deepEqual(entries.find((e) => e.kind === 'manufactured').date, d(2024, 8));
});

test('Labels and dates on one line, in any order, with any EXP word', () => {
  for (const [text, expiry] of [
    ['MFG 01/2025   EXP 12/2027', d(2027, 12)], ['B.No. AT12 | MFG 08/2024 | EXP 07/2026', d(2026, 7)], ['Exp. Dt. 03/2027', d(2027, 3)],
    ['Expires on 17/03/2027', d(2027, 3, 17)], ['EXPIRY: JULY 2026', d(2026, 7)], ['EXP MFG 01/2025', null],
  ]) assert.deepEqual(expiryOf(entriesOf(rows(text))), expiry, text);
});

test('Expiry mentioned in a sentence: no expiry is taken', () => {
  assert.equal(expiryOf(entriesOf(rows('Do not use after the expiry date', 'MFG 08/2024'))), null);
  assert.equal(expiryOf(entriesOf(rows('Do not use after the expiry date 08/2026'))), null);
  assert.equal(expiryOf(entriesOf(rows('Mfd by XYZ Pharma 2024', 'Mfg Lic. No.: M/667/2015'))), null);
});

test('the mesh: an entry needs two copies, grows across reads, and is replaced with a different strip', () => {
  const one = extractFields(azithral.lines);
  assert.deepEqual(agree([one, extractFields([])]).entries, [], 'one copy is not enough');
  const first = agree([one, one]);
  const back = { ...first, entries: [{ label: 'Storage', value: 'Below 30C', kind: 'text' }] };
  const merged = mergeReading(first, back);
  assert.equal(valueOf(merged.entries, 'Storage'), 'Below 30C');
  assert.equal(valueOf(merged.entries, 'Batch No.'), 'AT2408');
  assert.equal(mergeReading(first, { ...back, name: 'Crocin' }).entries.length, 1, 'a different strip starts again');
});

test('which entry a question asks about', () => {
  const entries = entriesOf(toRows(azithral.lines));
  for (const [question, label] of [['what is the batch number', 'Batch No.'], ['how much does it cost', 'MR.P'], ['when was it made', 'Mfg Date'],
    ['what is the colour', 'Colour'], ['licence number?', 'Mg Lic. No.']]) {
    assert.equal(findEntry(entries, question)?.label, label, question);
  }
  assert.equal(findEntry(entries, 'what is the weight'), null);
  assert.equal(findEntry(entries, 'what is the number'), null, 'a weak word alone matches nothing');
});

// ---------- asking about printed details ----------
const meshed = (over = {}) => reading({ entries: entriesOf(toRows(azithral.lines)), ...over });

test('Asked for a printed detail: the batch number, as printed', async () => {
  const t = setup({ readings: [meshed()] });
  await t.hear('What is the batch number?');
  assert.equal(t.said[0].text, 'The Batch No. is AT2408. Do you want to know what this medicine is?');
});

test('Asked when it was made: the manufacturing date, never called the expiry', async () => {
  const t = setup({ readings: [meshed()] });
  await t.hear('When was it made?');
  assert.equal(t.said[0].text, 'It was made in August 2024. Do you want to know what this medicine is?');
  assert.doesNotMatch(t.text(), /expir/i);
});

test('Detail not on the label: said so, nothing guessed', async () => {
  const t = setup({ readings: [meshed()] });
  await t.hear('What is the storage temperature?');
  assert.equal(t.said[0].text, 'That is not found on the label. Do you want to know what this medicine is?');
});

test('a detail question that is really the expiry or dosage keeps their rules', async () => {
  const t = setup({ readings: [meshed({ dosage: 'Dosage: As directed by the Physician' })], agent: {
    decide: async (r) => ({ action: { name: 'read_medicine', args: { topic: 'detail', detail: r.text } } }),
  } });
  await t.hear('expiry date please');
  assert.match(t.said[0].text, /^The expiry is on February 2027/);
  t.clear();
  await t.hear('the dosage line');
  assert.match(t.said[0].text, /^The label says: Dosage: As directed by the Physician\./);
});
