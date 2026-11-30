// Every labelled entry printed on a label, with no fixed list of fields: each label paired with its value however
// it is printed (joined by a colon, side by side in columns, or the value below the label), and every date parsed
// and tagged. The expiry is only ever a date whose label is an EXP word (safety-rules decision 8).
import { clean } from './intent.js';

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DMY = /^(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})(?!\d)/;
const MY = /^(\d{1,2})\s*[/.\-]\s*(\d{4}|\d{2})(?!\d|\s*[/.\-]\s*\d)/;
const NAMED = /^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s.\-/',]*(\d{4}|\d{2})(?!\d)/;

// Labels: an EXP word, a manufacturing word, each optionally followed by DATE/DT and ON.
const TAIL = String.raw`(?![A-Z])(?:\s*\.)?(?:\s*(?:DATE|DT)(?![A-Z])\.?)?(?:\s*ON(?![A-Z]))?`;
const EXP_WORD = String.raw`EXP(?:IRY|IRES|Y)?${TAIL}`;
const MFG_WORD = String.raw`(?:MFG|MFD|MFGD|MANUFACTURED|MANUFACTURING|PKD|PACKED|DOM)${TAIL}|MG\s*DATE(?![A-Z])\.?`; // "Mg Date": a common misread of "Mfg Date"
const MARKER = new RegExp(String.raw`(?<![A-Z])(?:(${EXP_WORD})|(${MFG_WORD}))`, 'g');
const SEPARATORS = /^[\s.:\-]*/;
const WINDOW = 3; // rows a label waits for its value: labels in one column, values in the next

const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
function valid(year, month, day) {
  const y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || y < 2000 || y > 2099) return null;
  if (day !== null && (day < 1 || day > lastDay(y, month))) return null;
  return { year: y, month, day };
}

// The date at the start of a text ("JUL. 2026", "07/2026", "17/03/2027") and how many characters it takes, or null.
function dateAt(text) {
  const t = String(text ?? '').toUpperCase();
  let m;
  let date = null;
  if ((m = t.match(DMY))) date = valid(+m[3], +m[2], +m[1]);
  else if ((m = t.match(MY))) date = valid(+m[2], +m[1], null);
  else if ((m = t.match(NAMED))) date = valid(+m[2], MONTHS.indexOf(m[1]) + 1, null);
  return date ? { date, length: m[0].length } : null;
}
export const parseDate = (text) => dateAt(String(text ?? '').trim())?.date ?? null;

const whole = (pattern, text) => {
  const u = String(text).toUpperCase().trim().replace(/[\s.:\-]+$/, '');
  const m = u.match(new RegExp(`^(?:${pattern})`));
  return Boolean(m) && u.slice(m[0].length).replace(/[\s.:\-]/g, '') === '';
};
// What a label says its value is: the expiry, the manufacturing date, or something else.
export const labelKind = (label) => (whole(EXP_WORD, label) ? 'expiry' : whole(MFG_WORD, label) ? 'manufactured' : null);

const labelLike = (t) => /^[A-Za-z][A-Za-z .'/&-]*$/.test(t) && t.length <= 30 && t.trim().split(/\s+/).length <= 4;
const valueLike = (t) => /\d/.test(t);
const tidy = (label) => label.trim().replace(/[\s:\-]+$/, '').trim();

export function entry(label, value) {
  const date = parseDate(value);
  const kind = labelKind(label) ?? (date ? 'date' : 'text');
  return { label: tidy(label), value: value.trim(), kind, ...(date && kind !== 'text' ? { date } : {}) };
}

// Inside one OCR line: labels and dates in order. A label directly followed by a date pairs with it; a label
// at the end of the line (or followed by another label) waits for a value; a label followed by other words
// ("expiry date printed on the pack", "Mfd by") is not a label.
function scan(text) {
  const upper = text.toUpperCase();
  const pairs = [];
  let waiting = null;
  let lastEnd = -1;
  for (const m of upper.matchAll(MARKER)) {
    // A label starts its own phrase: at the start, after a value, punctuation or another label, never mid-sentence ("after the expiry date").
    const before = text.slice(0, m.index).trimEnd();
    const afterLabel = lastEnd >= 0 && !text.slice(lastEnd, m.index).trim();
    lastEnd = m.index + m[0].length;
    if (before && !afterLabel && !/[\d.,:;|)\]/-]$/.test(before)) continue;
    const after = upper.slice(m.index + m[0].length);
    const rest = text.slice(m.index + m[0].length + after.match(SEPARATORS)[0].length);
    const found = dateAt(rest);
    const label = text.slice(m.index, m.index + m[0].length);
    if (found) {
      pairs.push(entry(label, rest.slice(0, found.length)));
      waiting = null;
    } else if (!rest.trim() || new RegExp(`^(?:${EXP_WORD}|${MFG_WORD})`).test(rest.toUpperCase())) {
      waiting = label;
    }
  }
  return { pairs, waiting };
}

// Text running up or down the strip: letters much smaller than a box that is taller than it is wide.
const sideways = (item) => Boolean(item.size && item.box && item.box.h > item.box.w && item.size < item.box.h * 0.6);

// What a label can take, and what a value is. Dates only ever go to date labels, so a price can never become a date.
const PRICE_LABEL = /^(m\.?\s?r\.?\s?p|price|rs|₹|mrp)\b|\b(m\.?\s?r\.?\s?p|rs\.?)\s*[:₹.]*$/i;
const BATCH_LABEL = /^(batch|b\.?\s?no|lot)\b/i;
const DATE_LABEL = /\b(date|dt)\b\.?$/i;
function labelType(label) {
  if (labelKind(label) || DATE_LABEL.test(label.trim().replace(/[:\s]+$/, ''))) return 'date';
  if (PRICE_LABEL.test(label.trim())) return 'price';
  if (BATCH_LABEL.test(label.trim())) return 'batch';
  return 'any';
}
const PRICE = /^(?:rs\.?\s*)?₹?\s*\d{1,5}\s?[.,]\s?\d{2}$/i;
function valueType(value) {
  if (parseDate(value)) return 'date';
  if (PRICE.test(value.trim())) return 'price';
  if (/[a-z]/i.test(value) && /\d/.test(value) && !/\s/.test(value.trim())) return 'code';
  return 'other';
}
const ACCEPTS = { date: ['date'], price: ['price'], batch: ['code', 'other'], any: ['code', 'other'] };
// Whether a value can belong to a label: a date to a date label, an amount to a price, never a price to a date.
export const fits = (label, value) => labelType(label) === 'any' ? valueType(value) !== 'date' || label === 'Date' : ACCEPTS[labelType(label)].includes(valueType(cleanValue(value)));

// "74. 77" is 74.77: a stamped value can carry a space after its decimal point.
const cleanValue = (value) => value.trim().replace(/^[:\s]+/, '').replace(/(\d)[.,]\s+(\d{2})\b/g, '$1.$2');
// A label and value stamped together with no colon: "B. NO. 6N40070", "B.No.GST41114", "Rs.31.94".
const INLINE = /^((?:[A-Za-z]{1,6}\.\s?){1,3})\s*(\S*\d.*)$/;

// One OCR line split into what it holds: complete pairs, a lone label, a lone value, or nothing useful.
function piecesOf(text) {
  const colon = text.indexOf(':');
  if (colon === 0) return { value: text.slice(1).trim() }; // ": 120.00" printed beside its label
  if (colon > 0 && labelLike(text.slice(0, colon).trim())) {
    const value = text.slice(colon + 1).trim();
    return value ? { pairs: [entry(text.slice(0, colon), value)] } : { label: text.slice(0, colon) };
  }
  const { pairs, waiting } = scan(text);
  if (pairs.length || waiting) return { pairs, label: waiting ?? undefined };
  if (parseDate(text)) return { value: text }; // "AUG. 2024" is a date, not the label "AUG." with the value 2024
  const inline = text.match(INLINE);
  if (inline && labelLike(inline[1].trim()) && inline[2].trim().split(/\s+/).length <= 3) return { pairs: [entry(inline[1], inline[2])] };
  if (labelLike(text)) return { label: text };
  if (valueLike(text) && text.trim().split(/\s+/).length <= 3) return { value: text };
  return {};
}

// Labels and values that did not pair inside a line are matched in reading order, by type, each value to a label
// to its left and at most a few lines away; among the possible matches the one with the least vertical distance
// wins. This handles values stamped half a line off their labels, labels in a side column, and a missing value.
function matchInOrder(labels, values) {
  const m = labels.length;
  const n = values.length;
  if (!m || !n) return [];
  const SKIP = 1e6;
  const cost = (i, j) => {
    const l = labels[i];
    const v = values[j];
    if (!ACCEPTS[l.type].includes(v.type)) return Infinity;
    if (l.box.x > v.box.x + v.box.w / 2) return Infinity; // a label is to the left of, or above, its value
    const dy = (v.box.y + v.box.h / 2) - (l.box.y + l.box.h / 2);
    const line = Math.max(l.box.h, v.box.h, 1);
    // Stamped dates, prices and batch numbers may sit a line or two off their label; anything else must share its line.
    if (Math.abs(dy) > (l.type === 'any' ? 0.6 : 3) * line) return Infinity;
    const gap = Math.max(0, v.box.x - (l.box.x + l.box.w)); // the nearer label beside a value wins
    if (l.type === 'any' && gap > 6 * line) return Infinity;
    return (dy / line) ** 2 + (gap / (8 * line)) ** 2;
  };
  // best[i][j]: least cost for labels i.. and values j.., values kept in order, each label used at most once.
  const best = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  const pick = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(null));
  for (let i = m; i >= 0; i -= 1) {
    for (let j = n; j >= 0; j -= 1) {
      if (j === n) { best[i][j] = 0; continue; }
      if (i === m) { best[i][j] = SKIP * (n - j); continue; }
      const options = [[best[i + 1][j], 'label'], [SKIP + best[i][j + 1], 'value']];
      const c = cost(i, j);
      if (c < Infinity) options.push([c + best[i + 1][j + 1], 'pair']);
      const [value, move] = options.reduce((a, b) => (b[0] < a[0] ? b : a));
      best[i][j] = value;
      pick[i][j] = move;
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < m && j < n;) {
    const move = pick[i][j];
    if (move === 'pair') { pairs.push([labels[i], values[j]]); i += 1; j += 1; } else if (move === 'label') i += 1; else j += 1;
  }
  return pairs;
}

// rows: [{ items: [{ text, box? }] }] in reading order, items left to right.
export function entriesOf(rows) {
  const entries = [];
  const labels = [];
  const values = [];
  rows.forEach((row, r) => {
    row.items.forEach((item, k) => {
      const text = item.text.trim();
      if (!text || sideways(item)) return;
      const box = item.box ?? { x: k * 100, y: r * 10, w: 90, h: 10 }; // no positions: one row per line
      const found = piecesOf(text);
      entries.push(...(found.pairs ?? []));
      if (found.label) labels.push({ text: found.label, type: labelType(found.label), box });
      if (found.value) {
        const value = cleanValue(found.value);
        values.push({ text: value, type: valueType(value), box: found.label ? { ...box, x: box.x + box.w / 2 } : box });
      }
    });
  });
  const byRead = (a, b) => (a.box.y + a.box.h / 2) - (b.box.y + b.box.h / 2) || a.box.x - b.box.x;
  labels.sort(byRead);
  values.sort(byRead);
  const used = new Set();
  for (const [label, value] of matchInOrder(labels, values)) {
    entries.push(entry(label.text, value.text));
    used.add(value);
  }
  // Dates printed with no label. Two: a medicine always expires after it is made, so the later is the expiry.
  // One: kept as a printed date, never the expiry.
  if (!entries.some((e) => e.kind === 'expiry' && e.date)) {
    const loose = values.filter((v) => !used.has(v) && v.type === 'date').map((v) => ({ text: v.text, date: parseDate(v.text) }));
    const distinct = [...new Map(loose.map((d) => [`${d.date.year}-${d.date.month}-${d.date.day}`, d])).values()];
    if (distinct.length === 2) {
      const [early, late] = distinct.sort((a, b) => utc(a.date) - utc(b.date));
      if (!entries.some((e) => e.kind === 'manufactured')) entries.push({ label: 'Date', value: early.text, kind: 'manufactured', date: early.date, inferred: true });
      entries.push({ label: 'Date', value: late.text, kind: 'expiry', date: late.date, inferred: true });
    } else {
      for (const d of distinct) entries.push({ label: 'Date', value: d.text, kind: 'date', date: d.date });
    }
  }
  const seen = new Set();
  return entries.map((e) => ({ ...e, value: cleanValue(e.value) }))
    .filter((e) => e.value && !seen.has(entryKey(e)) && seen.add(entryKey(e)));
}

const utc = (d) => Date.UTC(d.year, d.month - 1, d.day ?? 28);

// Spacing, case and punctuation may differ between copies; "M.R.P" and "MR.P" are the same label.
export const labelKey = (label) => clean(label).replace(/\b([a-z])\s(?=[a-z]\b)/g, '$1').replace(/\s+/g, ' ');
export const entryKey = (e) => `${labelKey(e.label)}=${clean(e.value).replace(/\s+/g, '')}`;

// The expiry and manufacturing dates read. An expiry that is not later than the manufacturing date read with it
// means one of them was misread, so neither is given.
function datesOf(entries) {
  const expiry = entries.find((e) => e.kind === 'expiry' && e.date)?.date ?? null;
  const manufactured = entries.find((e) => e.kind === 'manufactured' && e.date)?.date ?? null;
  if (expiry && manufactured && utc(expiry) <= utc(manufactured)) return { expiry: null, manufactured: null };
  return { expiry, manufactured };
}
export const expiryOf = (entries) => datesOf(entries).expiry;
export const manufacturedOf = (entries) => datesOf(entries).manufactured;
// A single date printed with no label: said as a printed date, never as the expiry.
export const loneDateOf = (entries) => {
  const dated = entries.filter((e) => e.date);
  return dated.length === 1 && dated[0].kind === 'date' ? dated[0].date : null;
};

// Which entry a question asks about: shared words between the question and a label, after mapping synonyms.
const SAME = {
  price: 'mrp', cost: 'mrp', costs: 'mrp', rate: 'mrp', mrp: 'mrp', made: 'mfg', make: 'mfg', manufactured: 'mfg',
  manufacture: 'mfg', manufacturing: 'mfg', mfg: 'mfg', mfd: 'mfg', mg: 'mfg', batch: 'batch', lot: 'batch',
  licence: 'lic', license: 'lic', lic: 'lic', expiry: 'exp', expire: 'exp', expires: 'exp', exp: 'exp',
  colour: 'colour', color: 'colour', storage: 'store', store: 'store', stored: 'store', no: 'no', number: 'no', rs: 'mrp', rupees: 'mrp',
};
const WEAK = new Set(['no', 'date']);
const words = (text) => labelKey(String(text).replace(/\bB\.?\s?No\b/gi, 'batch no').replace(/\.(?=\S)/g, '')).split(' ').filter(Boolean).map((w) => SAME[w] ?? w); // "MR.P" is "MRP"
export function findEntry(entries, question) {
  const asked = new Set(words(question).filter((w) => w.length > 1));
  let best = null;
  let score = 0;
  for (const e of entries) {
    const shared = words(e.label).filter((w) => asked.has(w));
    const dated = (asked.has('mfg') && e.kind === 'manufactured') || (asked.has('exp') && e.kind === 'expiry');
    const s = shared.length + (shared.some((w) => !WEAK.has(w)) ? 1 : 0) + (dated ? 2 : 0);
    if (shared.some((w) => !WEAK.has(w)) && s > score) [best, score] = [e, s];
  }
  return best;
}
