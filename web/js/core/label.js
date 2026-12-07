// Turns OCR lines from each processed copy into fields, and accepts a field only when two copies agree.
// OcrLine = { text, score, box: { x, y, w, h }, size? } (size: letter height, given by Cloud Vision for text in any direction)
import { entriesOf, expiryOf, manufacturedOf, entryKey, labelKey, entry, fits } from './entries.js';
import { findIngredient } from './ingredients.js';

const MIN_SCORE = 0.6; // shortcut: not tuned; set from real strip photos.
const NOT_A_NAME = /\b(ltd|limited|labs?|laboratories|pharma\w*|medicos|healthcare|remedies|industries|biotech|lifesciences|life sciences|private|pvt|company|marketed by|manufactured by|mfg|mfd|manufactured|marketed|batch|b\.?\s?no|m\.?r\.?p|rs|price|incl|taxes|store|keep|dosage|dose|warning|caution|schedule|composition|each|contains|physician|directed|children|exp|date|use before|best before|ip \d|tablets ip|capsules ip|lic|net)\b/i;
const NUTRITION = /^(energy|protein|carbohydrate|total sugar|sugar|total fat|saturated fat|fat|sodium|fib(re|er)|calories)\b.*\d/i;

export function toRows(lines) {
  const rows = [];
  for (const line of [...lines].sort((a, b) => a.box.y - b.box.y)) {
    // Text running up or down the strip is a row of its own: its tall box says nothing about the rows across it.
    if (line.size && line.size < line.box.h * 0.6) {
      rows.push({ mid: Infinity, h: 0, items: [line] });
      continue;
    }
    const mid = line.box.y + line.box.h / 2;
    const row = rows.find((r) => Math.abs(r.mid - mid) < Math.min(r.h, line.box.h) * 0.6);
    if (row) row.items.push(line);
    else rows.push({ mid, h: line.box.h, items: [line] });
  }
  return rows.map((r) => {
    const items = r.items.sort((a, b) => a.box.x - b.box.x);
    return { items, text: items.map((i) => i.text).join(' ') };
  });
}

// The generic line: the ingredients ending with the dosage form, on one line or two ("Silodosin 8 mg and" /
// "Dutasteride 0.5 mg Capsules"). It is the composition when no "Composition" line is printed, and never the name.
const DOSAGE_END = /\b(tablets?|capsules?|syrup|suspension|injection|cream|gel|drops|ointment)\b(\s+(ip|bp|usp))?(\s+\d+(\.\d+)?\s?(mg|mcg|g|ml)\b)?\.?\s*$/i;
const CARRIES_ON = /(\band|&|,|\bmg|\bwith)\s*$/i;
function genericBlock(rows) {
  for (let r = 0; r < rows.length; r += 1) {
    const text = rows[r].text.trim();
    const before = text.replace(DOSAGE_END, '').trim();
    if (!DOSAGE_END.test(text) || !/[A-Za-z]{5}/.test(before) || /^(for|per|each|\d)/i.test(text)) continue;
    const previous = rows[r - 1]?.text.trim();
    return previous && CARRIES_ON.test(previous) && !/^\d/.test(previous) ? { text: `${previous} ${text}`, rows: [r - 1, r] } : { text, rows: [r] };
  }
  return null;
}

// The brand: the largest letters, but never the generic line or a line naming a dosage form or strength.
const GENERIC_WORDS = /\b(tablets?|capsules?|syrup|suspension|injection|cream|gel|drops|ointment|hydrochloride)\b|\b\d+(\.\d+)?\s?(mg|mcg|ml|iu)\b|\b(ip|bp|usp)\b/i;
const MARKS = /[®Ⓡ™]|\b(TM|R)\b(?=\s*$)/g;
function findName(rows, skip = new Set()) {
  const candidates = rows.flatMap((row, r) => (skip.has(r) ? [] : row.items)
    .filter((i) => /[A-Za-z]{3}/.test(i.text) && !NOT_A_NAME.test(i.text) && !GENERIC_WORDS.test(i.text))
    .map((item) => ({ item, row })));
  if (!candidates.length) return null;
  const height = (i) => i.size ?? i.box.h; // letter height, whatever direction the text runs
  const best = candidates.reduce((a, b) => (height(b.item) > height(a.item) ? b : a));
  // Brand and strength are often split into two boxes of similar height.
  return best.row.items
    .filter((i) => i === best.item || (height(i) >= height(best.item) * 0.75 && /^\W*\d{2,4}\s*(mg)?\W*$/i.test(i.text)))
    .map((i) => i.text.replace(MARKS, '').trim())
    .join(' ');
}

// How many the strip holds, as printed: "Strip of 10", "1 x 10" or "10x10 Tablets" (the per-strip number),
// or "10 Tablets". "IP" after the word is a pharmacopoeia mark, not a count.
export function packSize(text) {
  const m = text.match(/\b(?:strip|pack)[ \t]+of[ \t]+(\d{1,3})\b/i)
    // "1 x 10", "10x10", "20 x 7 x 10 Tablets": the last number is the count in one strip.
    ?? text.match(/(?<![\d.\w])\d{1,3}(?:[ \t]*[x×][ \t]*\d{1,3})*[ \t]*[x×][ \t]*(\d{1,3})(?![\d.])(?![ \t]*(?:cm|mm|ml|g)\b)/i)
    ?? text.match(/(?<![\d.])(\d{1,3})[ \t]*(?:tablets|tabs?|capsules|caps?)\b(?![ \t]*ip\b)/i);
  const n = m ? Number(m[1]) : 0;
  return n > 0 ? n : null;
}

const TIERS = [[0.8, 'largest'], [0.55, 'larger'], [0.35, 'large']];

// Every line once, largest letters first, each in a tier relative to the largest line.
export function rankTexts(items) {
  const best = new Map();
  for (const t of items) {
    const key = normalise(t.text);
    if (key && !(best.get(key)?.size >= t.size)) best.set(key, { text: t.text.trim(), size: t.size });
  }
  const list = [...best.values()].sort((a, b) => b.size - a.size);
  const top = list[0]?.size || 1;
  return list.map((t) => ({ ...t, tier: TIERS.find(([ratio]) => t.size >= top * ratio)?.[1] ?? 'small' }));
}

const COMPOSITION = /^(composition\b|each\b.*\bcontains?\b)/i;
const STRENGTH = /\b\d+(\.\d+)?\s?(mg|mcg|µg|g|ml|iu)\b/i;
const GENERIC = /\b(tablets?|capsules?|syrup|injection|suspension|gel|cream|drops)\s+(i\.?p|b\.?p|u\.?s\.?p)\b/i;
const MAKER = /^(?:manufactured|marketed|mfd\.?|mkt\.?d?\.?)\s+(?:and marketed\s+)?by\s*[:\-]?\s*/i;

// The composition: the content of a "Composition" or "Each tablet contains" line and the strength lines after it.
function compositionOf(rows) {
  const at = rows.findIndex((r) => COMPOSITION.test(r.text.trim()));
  if (at < 0) return null;
  const strip = (t) => t.trim().replace(/^composition\s*[:\-]?\s*/i, '').replace(/^each\b.*?\bcontains?\s*[:\-]?\s*/i, '').trim();
  const parts = [];
  if (STRENGTH.test(strip(rows[at].text))) parts.push(strip(rows[at].text));
  for (const row of rows.slice(at + 1, at + 5)) {
    const t = strip(row.text);
    if (STRENGTH.test(t) && !/\b(exp|mfg|mrp|batch)\b/i.test(t)) parts.push(t);
    else if (parts.length) break;
  }
  return parts.length ? parts.join(', ') : null;
}

export function extractFields(ocrLines) {
  const lines = ocrLines.filter((l) => l.score >= MIN_SCORE && l.text.trim());
  const rows = toRows(lines);
  const all = rows.map((r) => r.text).join('\n');
  const first = (test) => rows.find((r) => test.test(r.text.trim()))?.text.trim() ?? null;
  const entries = entriesOf(rows); // every labelled entry printed: the metadata mesh
  const generic = genericBlock(rows);
  return {
    name: findName(rows, new Set(generic?.rows ?? [])),
    ingredient: findIngredient(all),
    expiry: expiryOf(entries),
    manufactured: manufacturedOf(entries),
    entries,
    dosage: first(/^(dosage|dose)\b/i),
    packCount: packSize(all),
    warnings: rows.filter((r) => /^(warning|caution)\b/i.test(r.text.trim())).map((r) => r.text.trim()),
    nutrition: rows.filter((r) => NUTRITION.test(r.text.trim())).map((r) => r.text.trim()),
    texts: rankTexts(lines.map((l) => ({ text: l.text, size: l.size ?? l.box.h }))),
    composition: compositionOf(rows) ?? generic?.text ?? null,
    generic: rows.find((r) => GENERIC.test(r.text) && !COMPOSITION.test(r.text.trim()))?.text.trim() ?? generic?.text ?? null,
    maker: rows.map((r) => r.text.trim()).filter((t) => MAKER.test(t)).map((t) => t.replace(MAKER, '').trim()).find(Boolean) ?? null,
  };
}

// Spacing, case and punctuation may differ between copies. Digits never change.
export const normalise = (value) => String(value).toUpperCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

// Which fields a reading has, for the log: { found: [...], missing: [...] }.
export function fieldsFound(reading) {
  const names = Object.keys(keyOf).filter((k) => k !== 'ingredient');
  const found = names.filter((k) => reading?.[k] !== null && reading?.[k] !== undefined);
  return { found, missing: names.filter((k) => !found.includes(k)) };
}

const keyOf = {
  name: normalise,
  ingredient: normalise,
  expiry: (e) => `${e.year}-${e.month}-${e.day ?? ''}`,
  manufactured: (e) => `${e.year}-${e.month}-${e.day ?? ''}`,
  dosage: normalise,
  packCount: String,
  composition: normalise,
  generic: normalise,
  maker: normalise,
};

function accept(values, key) {
  const seen = new Map();
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const k = key(value);
    if (seen.has(k)) return seen.get(k);
    seen.set(k, value);
  }
  return null;
}

export function labelIdOf(name, expiry) {
  if (!name) return null;
  return expiry ? `${normalise(name)}|${expiry.year}-${expiry.month}${expiry.day ? `-${expiry.day}` : ''}` : normalise(name);
}

// Two copies often read the brand the same and differ only in what follows it ("Azicip 2500" / "Azicip 250 20",
// "Okacet entender" / "Okacet"): the words they share from the start are the name.
function sharedName(names) {
  const [a, b] = names.filter(Boolean).map((n) => n.trim().split(/\s+/));
  if (!a || !b) return null;
  const shared = [];
  for (let i = 0; i < Math.min(a.length, b.length) && normalise(a[i]) === normalise(b[i]); i += 1) shared.push(a[i]);
  return shared.length && /[A-Za-z]{4}/.test(shared[0]) ? shared.join(' ') : null;
}

export function agree(copies) {
  const reading = {};
  for (const [field, key] of Object.entries(keyOf)) reading[field] = accept(copies.map((c) => c[field]), key);
  reading.name ??= sharedName(copies.map((c) => c.name));
  for (const field of ['warnings', 'nutrition']) {
    const flat = copies.flatMap((c) => [...new Map(c[field].map((t) => [normalise(t), t])).values()]);
    const counts = new Map();
    for (const text of flat) counts.set(normalise(text), [...(counts.get(normalise(text)) ?? []), text]);
    reading[field] = [...counts.values()].filter((v) => v.length >= 2).map((v) => v[0]);
  }
  // A line is kept when two copies read it the same; its size is the larger of the two.
  const seen = new Map();
  for (const copy of copies) {
    for (const t of new Map((copy.texts ?? []).map((x) => [normalise(x.text), x])).values()) {
      seen.set(normalise(t.text), [...(seen.get(normalise(t.text)) ?? []), t]);
    }
  }
  reading.texts = rankTexts([...seen.values()].filter((v) => v.length >= 2).map((v) => v.reduce((a, b) => (b.size > a.size ? b : a))));
  // An entry is kept when two copies read the same label and value.
  const read = new Map();
  for (const copy of copies) for (const e of new Map((copy.entries ?? []).map((x) => [entryKey(x), x])).values()) read.set(entryKey(e), [...(read.get(entryKey(e)) ?? []), e]);
  reading.entries = [...read.values()].filter((v) => v.length >= 2).map((v) => v[0]);
  reading.labelId = labelIdOf(reading.name, reading.expiry);
  return reading;
}

export const emptyReading = () => agree([]);

// The second reader: Sarvam's model read the same text. Nothing it gives is used unless every copy read contains
// it (letters and digits, ignoring spacing and punctuation). The rules lead; the model fills what they did not
// find. The expiry is cross-checked: the two readers must not contradict each other (label-image-processing,
// "Label read by two readers").
const squash = (text) => String(text ?? '').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
const sameDate = (a, b) => Boolean(a && b) && a.year === b.year && a.month === b.month && (a.day ?? 0) === (b.day ?? 0);
export function withModelReading(reading, model, copies) {
  if (!model) return reading;
  const texts = copies.filter((c) => c?.length).map((lines) => squash(lines.map((l) => l.text).join(' ')));
  const inText = (value) => Boolean(squash(value)) && texts.length > 0 && texts.every((t) => t.includes(squash(value)));
  const tallest = Math.max(1, ...copies.flat().map((l) => l.size ?? l.box?.h ?? 0));
  const bigEnough = (name) => copies[0]?.some((l) => squash(l.text).includes(squash(name)) && (l.size ?? l.box?.h ?? 0) >= 0.7 * tallest);
  const read = (model.entries ?? [])
    .filter((e) => inText(e.value) && (e.label === 'Date' || inText(e.label)) && fits(e.label, e.value))
    .map((e) => entry(e.label, e.value))
    .filter((e) => e.label !== 'Date' || e.date); // "Date" is the model's word for an unlabelled date
  const theirs = { expiry: expiryOf(read), manufactured: manufacturedOf(read) };
  const known = new Set((reading.entries ?? []).map((e) => labelKey(e.label)));
  const merged = { ...reading, entries: [...(reading.entries ?? []), ...read.filter((e) => !known.has(labelKey(e.label)))] };
  const ours = { expiry: reading.expiry, manufactured: reading.manufactured };
  // The readers contradict each other only when both found an expiry and they differ. (Measured on the VoAI
  // dataset, the model pairs stamped values less reliably than the rules, so it does not veto them otherwise.)
  const clash = Boolean(ours.expiry && theirs.expiry && !sameDate(ours.expiry, theirs.expiry));
  merged.expiry = clash ? null : ours.expiry ?? theirs.expiry;
  merged.manufactured = clash ? null : ours.manufactured ?? theirs.manufactured;
  // After merging, an expiry must still be later than the manufacturing date: what the model added gives way.
  const time = (d) => Date.UTC(d.year, d.month - 1, d.day ?? 28);
  if (merged.expiry && merged.manufactured && time(merged.expiry) <= time(merged.manufactured)) {
    if (!ours.manufactured) merged.manufactured = null;
    else if (!ours.expiry) merged.expiry = null;
    else merged.expiry = merged.manufactured = null;
  }
  const name = model.name?.replace(/[®Ⓡ™]/g, '').trim();
  if (!merged.name && name && inText(name) && bigEnough(name) && !NOT_A_NAME.test(name)) merged.name = name;
  if (!merged.composition && model.generic && inText(model.generic)) merged.composition = model.generic;
  if (!merged.generic && model.generic && inText(model.generic)) merged.generic = model.generic;
  if (!merged.packCount && model.packPerStrip && texts.every((t) => t.includes(String(model.packPerStrip)))) merged.packCount = model.packPerStrip;
  merged.labelId = labelIdOf(merged.name, merged.expiry);
  return merged;
}

// Adds a new read to what is already known about the same strip, keeping the first accepted value of
// each field. A different name or expiry means a different strip (an expired strip may share the name),
// so the new read starts again.
export function mergeReading(known, read) {
  const differs = (field) => read[field] && known[field] && keyOf[field](read[field]) !== keyOf[field](known[field]);
  if (!known || differs('name') || differs('expiry')) return read;
  const merged = { ...read };
  for (const field of Object.keys(keyOf)) merged[field] = known[field] ?? read[field];
  for (const field of ['warnings', 'nutrition']) merged[field] = read[field]?.length ? read[field] : (known[field] ?? []);
  merged.texts = rankTexts([...(known.texts ?? []), ...(read.texts ?? [])]); // both sides of the strip together
  // The mesh grows with each read: one value per label, the first read kept.
  const byLabel = new Map();
  for (const e of [...(known.entries ?? []), ...(read.entries ?? [])]) if (!byLabel.has(labelKey(e.label))) byLabel.set(labelKey(e.label), e);
  merged.entries = [...byLabel.values()];
  merged.labelId = labelIdOf(merged.name, merged.expiry);
  return merged;
}
