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

function entry(label, value) {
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
const short = (t) => t.trim().split(/\s+/).length <= 3 || Boolean(parseDate(t));

// The label a value on a later line belongs to: with positions, the nearest label above it or to its left;
// without them, the first one waiting (labels in one column, values in the next).
function owner(pending, item, r) {
  const live = pending.filter((p) => p.row < r && r - p.row <= WINDOW);
  if (!live.length) return null;
  if (!item.box || live.some((p) => !p.box)) return live[0];
  const left = live.filter((p) => p.box.x <= item.box.x + item.box.w / 2);
  const cost = (p) => (item.box.y - p.box.y) + 0.5 * Math.abs(item.box.x - p.box.x);
  return left.length ? left.reduce((a, b) => (cost(b) < cost(a) ? b : a)) : null;
}

// rows: [{ items: [{ text, box? }] }] in reading order, items left to right.
export function entriesOf(rows) {
  const entries = [];
  const pending = []; // { label, row, box }
  rows.forEach((row, r) => {
    let before = null; // a label just before, in this row
    const wait = (label, box) => {
      for (let i = pending.length - 1; i >= 0; i -= 1) if (pending[i].row === r) pending.splice(i, 1); // passed over
      before = { label, row: r, box };
      pending.push(before);
    };
    const take = (text, item) => {
      const label = before ?? (short(text) ? owner(pending, item, r) : null);
      if (label) {
        entries.push(entry(label.label, text));
        pending.splice(pending.indexOf(label), 1);
      }
      before = null;
    };
    for (const item of row.items) {
      const text = item.text.trim();
      if (!text || sideways(item)) continue;
      const colon = text.indexOf(':');
      if (colon > 0 && labelLike(text.slice(0, colon).trim())) {
        const value = text.slice(colon + 1).trim();
        if (value) {
          entries.push(entry(text.slice(0, colon), value));
          before = null;
        } else wait(text.slice(0, colon), item.box);
        continue;
      }
      const { pairs, waiting } = scan(text);
      if (pairs.length || waiting) {
        entries.push(...pairs);
        if (waiting) wait(waiting, item.box);
        else before = null;
      } else if (labelLike(text)) wait(text, item.box);
      else if (valueLike(text)) take(text, item);
      else before = null;
    }
  });
  const seen = new Set();
  return entries.filter((e) => e.value && !seen.has(entryKey(e)) && seen.add(entryKey(e)));
}

// Spacing, case and punctuation may differ between copies; "M.R.P" and "MR.P" are the same label.
export const labelKey = (label) => clean(label).replace(/\b([a-z])\s(?=[a-z]\b)/g, '$1').replace(/\s+/g, ' ');
export const entryKey = (e) => `${labelKey(e.label)}=${clean(e.value).replace(/\s+/g, '')}`;

// The date an EXP label gives, or null: never a manufacturing or other date.
export const expiryOf = (entries) => entries.find((e) => e.kind === 'expiry' && e.date)?.date ?? null;
export const manufacturedOf = (entries) => entries.find((e) => e.kind === 'manufactured' && e.date)?.date ?? null;

// Which entry a question asks about: shared words between the question and a label, after mapping synonyms.
const SAME = {
  price: 'mrp', cost: 'mrp', costs: 'mrp', rate: 'mrp', mrp: 'mrp', made: 'mfg', make: 'mfg', manufactured: 'mfg',
  manufacture: 'mfg', manufacturing: 'mfg', mfg: 'mfg', mfd: 'mfg', mg: 'mfg', batch: 'batch', lot: 'batch',
  licence: 'lic', license: 'lic', lic: 'lic', expiry: 'exp', expire: 'exp', expires: 'exp', exp: 'exp',
  colour: 'colour', color: 'colour', storage: 'store', store: 'store', stored: 'store', no: 'no', number: 'no',
};
const WEAK = new Set(['no', 'date']);
const words = (text) => labelKey(String(text).replace(/\.(?=\S)/g, '')).split(' ').filter(Boolean).map((w) => SAME[w] ?? w); // "MR.P" is "MRP"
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
