// The conversation agent's side of the assistant: what the model's actions mean, and the checks every model
// reply must pass before it is spoken. Plain functions; the model itself is behind ports.agent.
import { clean } from './intent.js';
import { WORDS as W } from './more-words.js';
import { formatDate } from './templates.js';
import { LANGUAGES } from './language.js';

// Sentences that keep the user safe. They are spoken word for word and in their place, never reworded.
export const MUST_SAY = new Set([
  'warn.expired', 'notice.week', 'notice.month', 'safety.emergency', 'dial.trying', 'dial.manual', 'help.unwell', 'doctor.now',
  'id.confirm_doctor', 'dose.printed', 'dose.none', 'dose.withheld', 'rec.none', 'safety.printed', 'safety.ask', 'safety.cannot_tell',
  'more.advise', 'took.ack', 'risk.question', 'risk.reask', 'retry.final', 'retry.no_expiry', 'cloud.blocked',
]);

export const TOPICS = {
  identify: ['identify', 'all'], expiry: ['identify', 'expiry'], dosage: ['dose', null], count: ['identify', 'count'],
  composition: ['identify', 'composition'], description: ['identify', 'describe'], read_all: ['identify', 'text'],
  nutrition: ['identify', 'nutrition'], warnings: ['safety', 'warnings'], which_to_take: ['safety', 'which_take'],
  took_one: ['safety', 'took'], took_more: ['safety', 'took_more'], detail: ['identify', 'detail'], shelf: ['identify', 'shelf'],
};
export const COMMANDS = new Set(['start_over', 'back', 'later', 'continue', 'take_photo', 'open_settings', 'next']);
const LANGS = new Set(Object.keys(LANGUAGES));

// The model's action as something the assistant already knows how to do, or null when it is not one.
export function fromAction(action) {
  const args = action?.args ?? {};
  switch (action?.name) {
    case 'read_medicine': {
      const topic = TOPICS[args.topic];
      if (!topic) return null;
      const detail = typeof args.detail === 'string' && args.detail.trim() ? { detail: args.detail.trim() } : {};
      const medicine = typeof args.medicine === 'string' && args.medicine.trim() ? { medicine: args.medicine.trim() } : {};
      return { intent: { name: topic[0], aspect: topic[1] }, ...detail, ...medicine, ...(args.topic === 'shelf' ? { shelf: true } : {}) };
    }
    case 'answer_question': return ['yes', 'no'].includes(args.answer) ? { answer: args.answer } : null;
    case 'get_help': return ['emergency', 'unwell'].includes(args.kind) ? { intent: { name: 'safety', aspect: args.kind } } : null;
    case 'set_language': return LANGS.has(args.language) ? { language: args.language } : null;
    case 'app_command': return COMMANDS.has(args.command) ? { command: args.command } : null;
    case 'describe_surroundings': return typeof args.question === 'string' && args.question.trim() ? { intent: { name: 'scene', aspect: null }, text: args.question } : null;
    default: return null;
  }
}

// Numbers written in Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada or Malayalam digits count the same as 0-9.
const toAscii = (text) => String(text ?? '').replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, (d) => String((d.charCodeAt(0) - 6) & 0xf)); // each block starts at ...6
export const numbers = (text) => (toAscii(text).match(/\d+/g) ?? []).map(Number).sort((a, b) => a - b);

// Dosage talk: amounts, dose words and "safe to take", in each language.
const ADVICE = new RegExp(`\\b(\\d+\\s*(mg|mcg|ml)|dos(e|es|age)|safe to take)\\b|खुराक|डोज़|మోతాదు|డోస్|ಡೋಸ್|ಪ್ರಮಾಣ|${W.advice}`, 'iu');

// The dates a draft states, exactly as it writes them, so "February" cannot become "March".
export const datesIn = (segments, lang) => segments.filter((s) => s.slots?.month && s.slots?.year).map((s) => formatDate(s.slots, lang));

// A worded reply keeps the draft's numbers and dates and every safety sentence in place. Any number it adds must
// be printed in the mesh of entries read (allowed); with no mesh, none may be added.
export function keepsFacts(draft, reply, { mustSay = [], dates = [], allowed = [] } = {}) {
  const said = String(reply ?? '').trim();
  if (!said) return false;
  const have = numbers(said);
  const need = numbers(draft);
  const extra = [...have];
  for (const n of need) {
    const at = extra.indexOf(n);
    if (at < 0) return false; // a number of the draft was dropped or changed
    extra.splice(at, 1);
  }
  const printed = new Set([...need, ...allowed]);
  if (extra.some((n) => !printed.has(n))) return false;
  if (!dates.every((d) => said.includes(d)) || !mustSay.every((s) => said.includes(s))) return false;
  if (mustSay.length && draft.startsWith(mustSay[0]) && !said.startsWith(mustSay[0])) return false;
  return !ADVICE.test(said) || ADVICE.test(draft);
}

// Talk with no action may hold no medicine fact: no number the user did not say, not the remembered name, no dosage.
export function safeChat(say, heard, medicineName = null) {
  const said = String(say ?? '').trim();
  if (!said || ADVICE.test(said)) return false;
  const allowed = new Set(numbers(heard));
  if (numbers(said).some((n) => !allowed.has(n))) return false;
  const words = clean(said).split(' ');
  return !clean(medicineName ?? '').split(' ').some((w) => w.length >= 4 && words.includes(w));
}
