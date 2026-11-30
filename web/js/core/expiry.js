// Expiry parsing and date windows. Dates are { year, month, day|null }.
import { entriesOf, expiryOf } from './entries.js';

const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

// The expiry printed in one line of text: a date whose label is an EXP word (safety-rules decision 8).
export const parseExpiry = (text) => expiryOf(entriesOf([{ items: [{ text: String(text) }] }]));

const utc = (d) => Date.UTC(d.year, d.month - 1, d.day);

// A date with no day stays valid through the end of its month.
export const lastValidDay = (e) => ({ year: e.year, month: e.month, day: e.day ?? lastDay(e.year, e.month) });

function addMonthClamped(d) {
  const year = d.month === 12 ? d.year + 1 : d.year;
  const month = (d.month % 12) + 1;
  return { year, month, day: Math.min(d.day, lastDay(year, month)) };
}

export function classify(expiry, today) {
  if (!expiry) return 'unknown';
  const last = utc(lastValidDay(expiry));
  if (last < utc(today)) return 'expired';
  if (last <= utc(today) + 7 * 864e5) return 'week';
  if (last <= utc(addMonthClamped(today))) return 'month';
  return 'later';
}

export function monthsLeft(expiry, today) {
  const last = lastValidDay(expiry);
  const whole = (last.year - today.year) * 12 + (last.month - today.month);
  return Math.max(0, last.day < today.day ? whole - 1 : whole);
}

export const todayFrom = (date) => ({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
