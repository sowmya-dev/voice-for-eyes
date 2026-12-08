// The shelf: every medicine shown in the session, with everything read from it, so that a later question can be
// answered about a medicine that is no longer in front of the camera (session-memory, "Medicines shown earlier").
import { clean } from './intent.js';
import { WORDS as W } from './more-words.js';

const GENERIC = new Set(['tablet', 'tablets', 'capsule', 'capsules', 'syrup', 'strip', 'medicine']);
const nameWords = (name) => clean(name).split(' ').filter((w) => w.length >= 4 && !GENERIC.has(w));
const numbersIn = (text) => clean(text).split(' ').filter((w) => /^\d+$/.test(w));

// The shelf entry a question names: shared name words, then a shared strength, decide between namesakes.
export function named(entries, text) {
  const said = new Set(clean(text).split(' '));
  const strengths = new Set(numbersIn(text));
  let best = null;
  let score = 0;
  for (const entry of entries) {
    const name = entry.reading?.name;
    if (!name) continue;
    const words = nameWords(name).filter((w) => said.has(w)).length;
    if (!words) continue;
    const s = words * 10 + numbersIn(name).filter((n) => strengths.has(n)).length;
    if (s > score) [best, score] = [entry, s];
  }
  return best;
}

// The shelf entry with this name, as the model gives it.
export const byName = (entries, name) => named(entries, name ?? '');

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthOf = (word) => {
  const at = MONTHS.findIndex((m) => word === m || (word.length >= 3 && m.startsWith(word) && word !== 'may' ? true : word === m.slice(0, 3)));
  return at < 0 ? null : at + 1;
};
const MADE = /\b(made|manufactur\w*|mfg|mfd|packed|produced)\b/;

// A date the user mentions: a month and/or a year, and whether they mean when it expires or when it was made.
export function dateIn(text) {
  const words = clean(text).split(' ');
  const year = words.map((w) => (/^20\d\d$/.test(w) ? +w : null)).find(Boolean) ?? null;
  const month = words.map(monthOf).find(Boolean) ?? null;
  if (!year && !month) return null;
  return { year, month, kind: MADE.test(clean(text)) ? 'manufactured' : 'expiry' };
}

const ASKS_WHICH = new RegExp(`\\b(which|what|the one|any|is there|kaun|kaunsi|edi|ae|yavudu|yaavudu)\\b|कौन|ఏది|ఏ |ಯಾವುದು|${W.asksWhich}`, 'u');
// "Which one expires in 2029?": a date with a question about which medicine.
export const asksByDate = (text) => Boolean(dateIn(text)) && ASKS_WHICH.test(clean(text));

const LIST = new RegExp(`\\b(what|which) (medicines|tablets|strips|ones)\\b.*\\b(shown|showed|show)\\b|\\b(list|all) (the )?(medicines|tablets)\\b|\\bwhat (have|did) i (shown|showed|show)\\b|कौन सी दवाइयाँ|ఏ మందులు|ಯಾವ ಔಷಧಗಳು|${W.listShown}`, 'u');
export const asksForList = (text) => LIST.test(clean(text));

// The medicines on the shelf whose expiry (or manufacturing date) matches the date mentioned.
export function matchingDate(entries, date) {
  return entries.filter((entry) => {
    const d = entry.reading?.[date.kind];
    return d && (!date.year || d.year === date.year) && (!date.month || d.month === date.month);
  });
}
