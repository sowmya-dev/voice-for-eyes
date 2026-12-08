// Writing the answers: pure functions from a label, a date and an intent to the sentences (segments) to say.
// No state and no ports, so they are tested and read on their own. Used by the assistant (assistant.js).
import { clean } from './intent.js';
import { WORDS as W } from './more-words.js';
import { findEntry, labelKind, loneDateOf } from './entries.js';
import { formatDate } from './templates.js';
import { classify, monthsLeft, lastValidDay } from './expiry.js';
import { purposeFor } from './ingredients.js';
import { normalise } from './label.js';
import { LANGUAGES } from './language.js';

export const seg = (id, slots = {}) => ({ id, slots });
export const complete = (label, today) => Boolean(label.name && label.expiry) || classify(label.expiry, today) === 'expired';
export const partlyRead = (label) => Boolean(label.name || label.expiry);
export const memorable = (intent) => intent.name === 'dose' || (intent.name === 'identify' && ['all', 'expiry', 'composition', 'describe', 'detail'].includes(intent.aspect));
export const DOSAGE_LABEL = /^\s*dos(e|age)\b/i;
// The mesh as the model is given it: every entry read, label and value, as printed.
export const meshOf = (reading) => (reading?.entries ?? []).slice(0, 40).map((e) => `${e.label}: ${e.value}`.slice(0, 120));

// A spoken brand with its strength, for example "dolo 500", that does not match the label. A year is not a strength.
export function namesAnotherMedicine(text, label) {
  if (!label.name) return false;
  const spoken = clean(text).match(/\b(?!(?:tablet|capsule|take|after|about|only|than|year)\b)([a-z]{4,})\s?(?!(?:19|20)\d\d\b)(\d{3,4})\b/);
  return Boolean(spoken) && !normalise(label.name).includes(normalise(spoken[1] + spoken[2]));
}

export function relativeExpiry(expiry, today, lang) {
  if (!expiry) return null;
  const format = new Intl.RelativeTimeFormat(LANGUAGES[lang].bcp47, { numeric: 'always' });
  const last = lastValidDay(expiry);
  const days = Math.round((Date.UTC(last.year, last.month - 1, last.day) - Date.UTC(today.year, today.month - 1, today.day)) / 864e5);
  const months = monthsLeft(expiry, today);
  const text = Math.abs(days) < 31 || (days > 0 && months < 1) ? format.format(days, 'day')
    : days > 0 ? format.format(months, 'month') : format.format(Math.round(days / 30.4), 'month');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function tilesFor(label, today, lang, count = null) {
  return {
    name: label.name ?? null,
    expiry: relativeExpiry(label.expiry, today, lang),
    expiryPrinted: label.expiry ? formatDate(label.expiry, lang) : null,
    count: count === null ? null : String(count),
  };
}

export function expirySegment(label, today) {
  if (!label.expiry) return seg('unreadable.expiry');
  const months = monthsLeft(label.expiry, today);
  if (classify(label.expiry, today) === 'later' && months >= 1 && months <= 11) {
    return months === 1 ? seg('expiry.in_one') : seg('expiry.in', { n: months });
  }
  return seg('expiry.date', { ...label.expiry });
}

// Asked about the expiry: the printed date, then one plain sentence about what it means.
export function expiryAnswer(label, today) {
  if (!label.expiry) {
    // A single date printed with no label is said, but never as the expiry.
    const lone = loneDateOf(label.entries ?? []);
    return lone ? [seg('unreadable.expiry'), seg('expiry.lone', { ...lone })] : [seg('unreadable.expiry')];
  }
  const date = seg('expiry.date', { ...label.expiry });
  const window = classify(label.expiry, today);
  if (window === 'expired') return [date, seg('expiry.new_one')]; // the safety rules put the warning first
  const last = lastValidDay(label.expiry);
  const days = Math.round((Date.UTC(last.year, last.month - 1, last.day) - Date.UTC(today.year, today.month - 1, today.day)) / 864e5);
  if (days === 0) return [date, seg('expiry.today')];
  if (window === 'week' || window === 'month') return [date, days === 1 ? seg('expiry.day_left') : seg('expiry.days_left', { n: days })];
  const months = monthsLeft(label.expiry, today);
  if (months < 12) return [date, months <= 1 ? seg('expiry.good_month') : seg('expiry.good_months', { n: months })];
  const years = Math.floor(months / 12);
  return [date, years === 1 ? seg('expiry.good_year') : seg('expiry.good_years', { n: years })];
}

// A count is the full pockets seen, or the printed total minus the used (empty) pockets seen, said with
// how it was worked out. Never more used than the strip holds.
export function countFrom(result, label) {
  if (result?.count != null) {
    const segments = [result.count === 1 ? seg('count.visible_one') : seg('count.visible', { n: result.count })];
    // A detector that reads every pocket also says how many are empty, when its frames agree on it.
    if (result.emptyKnown && Number.isInteger(result.empty)) segments.push(result.empty === 0 ? seg('count.empty_none') : result.empty === 1 ? seg('count.empty_one') : seg('count.empty', { empty: result.empty }));
    return { n: result.count, segments };
  }
  const total = label?.packCount;
  const empty = result?.empty;
  if (empty == null || !total || empty > total) return null;
  return { n: total - empty, segments: [seg('count.from_pack', { total, empty, n: total - empty })] };
}

// Two frames showed the same few unclear pockets: "at least N", never a plain number (vision-model-pill-count decision 14).
export function approxFrom(result) {
  const a = result?.approx;
  if (!a || !Number.isInteger(a.pills) || !Number.isInteger(a.unsure)) return null;
  return a.unsure === 1 ? seg('count.approx_one', { n: a.pills }) : seg('count.approx', { n: a.pills, unsure: a.unsure });
}

// "What is written?": the kept lines, largest letters first, a page at a time. Dosage lines stay out,
// so the dosage keeps its own safety rules.
export const DOSAGE_LINE = /\b(dos(e|age)|directed|times (a|per) day|daily|once|twice|thrice|every \d+ ?(hours?|hrs?))\b/i;
export const TEXT_PAGE = 8;
export function textAnswer(label, start) {
  const all = label?.texts ?? [];
  const lines = all.filter((t) => !DOSAGE_LINE.test(t.text));
  if (!lines.length) return { segments: [seg(all.length ? 'text.no_dose' : 'text.none')], next: null };
  const page = lines.slice(start, start + TEXT_PAGE);
  const segments = [seg('text.lines', { text: page.map((t) => t.text.replace(/[.\s]+$/, '')).join('. ') })];
  if (start === 0 && lines.length < all.length) segments.push(seg('text.no_dose'));
  return { segments, next: start + TEXT_PAGE < lines.length ? start + TEXT_PAGE : null };
}

// What the medicine contains: the printed composition, else the generic name, else the ingredient found.
export function compositionSegment(label) {
  if (label.composition) return seg('comp.printed', { text: label.composition });
  if (label.generic) return seg('comp.generic', { text: label.generic });
  if (label.ingredient) return seg('comp.ingredient', { name: label.ingredient });
  return seg('comp.none');
}

export function composeMedicine(intent, label, today) {
  const plan = { intent: intent.name, aspect: intent.aspect, medicine: true, segments: [] };
  const name = label.name ? seg('id.name', { name: label.name }) : seg('unreadable.name');
  if (intent.name === 'dose') {
    plan.segments = [label.dosage ? seg('dose.printed', { text: label.dosage }) : seg('dose.none')];
  } else if (intent.aspect === 'expiry') {
    plan.segments = expiryAnswer(label, today);
  } else if (intent.aspect === 'composition') {
    plan.segments = [compositionSegment(label)];
  } else if (intent.aspect === 'detail') {
    // Any other printed detail, from the entries read. The expiry and the dosage keep their own rules.
    const entry = findEntry(label.entries ?? [], intent.detail ?? '');
    if (entry && labelKind(entry.label) === 'expiry') return composeMedicine({ name: 'identify', aspect: 'expiry' }, label, today);
    if (entry && DOSAGE_LABEL.test(entry.label)) return composeMedicine({ name: 'dose', aspect: null }, label, today);
    plan.segments = [!entry ? seg('detail.none')
      : entry.kind === 'manufactured' && entry.date ? seg('detail.made', { ...entry.date })
        : seg('detail.value', { label: entry.label, value: entry.value })];
  } else if (intent.aspect === 'describe') {
    // A few plain sentences, each only when it was read.
    const purposeKey = label.name ? purposeFor(label.ingredient) : null;
    plan.segments = [
      purposeKey ? seg('id.purpose', { name: label.name, purposeKey }) : name,
      ...(label.generic ? [seg('desc.generic', { text: label.generic })] : []),
      ...(label.composition ? [seg('comp.printed', { text: label.composition })] : []),
      ...(label.maker ? [seg('desc.maker', { text: label.maker })] : []),
      expirySegment(label, today),
      ...(label.packCount ? [seg('qty.pack', { n: label.packCount })] : []),
      ...(purposeKey ? [seg('id.confirm_doctor')] : []),
    ];
  } else {
    const purposeKey = label.name ? purposeFor(label.ingredient) : null;
    plan.segments = [
      purposeKey ? seg('id.purpose', { name: label.name, purposeKey }) : name,
      expirySegment(label, today),
      ...(label.packCount ? [seg('qty.pack', { n: label.packCount })] : []),
      ...(purposeKey ? [seg('id.confirm_doctor')] : []),
    ];
  }
  return plan;
}

export function saidTaken(text) {
  const t = ` ${clean(text)} `;
  if (new RegExp(` (two|2|do) |दो |రెండు|ಎರಡು|(${W.two})`, 'u').test(t)) return seg('more.said', { n: 2 });
  if (new RegExp(` (one|1|ek) |एक |ఒక|ಒಂದು|(${W.one})`, 'u').test(t)) return seg('more.said_one');
  return seg('more.said_some');
}
