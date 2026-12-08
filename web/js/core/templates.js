// Every spoken sentence comes from here. A segment is { id, slots }.
// The text of every language except English has NOT been reviewed by native speakers.
import { LANGUAGES } from './language.js';

const en = {
  'warn.expired': 'Warning: this has expired. Please do not take it.',
  'safety.emergency': 'If someone is with you, ask them to help you call 108 now. Call 108.',
  'dial.trying': "I am trying to open the phone dialer with 108. Press call. If it does not open, tap the Call 108 button.",
  'dial.manual': 'Dial 108 from a phone, or ask someone to. The number is 1 0 8.',
  'help.unwell': 'Please get help from someone nearby, and then contact a doctor.',
  'doctor.now': 'Please consult a doctor right away.',
  'notice.week': 'This medicine expires within 7 days.',
  'notice.month': 'This medicine expires within one month.',
  'id.name': 'This is {name}.',
  'id.purpose': 'This is {name}, {purpose}.',
  'look.still': "I can see {name}. Hold it there, I'm still reading the rest.",
  'offer.declined': 'Okay.',
  'strip.different': 'This is a different strip.',
  'id.confirm_doctor': 'Please confirm with a doctor or pharmacist before taking it.',
  'purpose.fever': 'a fever tablet',
  'purpose.allergy': 'an allergy tablet',
  'purpose.acidity': 'a tablet for acidity',
  'purpose.pain': 'a pain relief tablet',
  'purpose.antibiotic': 'an antibiotic',
  'purpose.sugar': 'a tablet for blood sugar',
  'purpose.pressure': 'a tablet for blood pressure',
  'expiry.in': 'Expires in {n} months.',
  'expiry.in_one': 'Expires in one month.',
  'expiry.date': 'The expiry is on {date}.',
  'comp.printed': 'It contains {text}.',
  'comp.generic': 'Its generic name is {text}.',
  'comp.ingredient': 'Its active ingredient is {name}.',
  'comp.none': 'I can\'t read what it contains.',
  'detail.value': 'The {label} is {value}.',
  'detail.made': 'It was made in {date}.',
  'detail.none': 'That is not found on the label.',
  'shelf.about': 'This is about {name}, which you showed earlier.',
  'shelf.no_count': 'I did not count {name} when you showed it.',
  'shelf.expires': 'Expiring in {when}: {names}.',
  'shelf.made': 'Made in {when}: {names}.',
  'shelf.none': 'None of the medicines you showed matches {when}.',
  'shelf.list': 'You showed me {names}.',
  'shelf.empty': 'You have not shown me any medicine yet.',
  'shelf.unseen': 'I have not seen {name} in this session.',
  'expiry.lone': '{date} is printed, but no label says it is the expiry.',
  'desc.generic': 'It is {text}.',
  'desc.maker': 'It is made by {text}.',
  'expiry.new_one': 'Please get a new one.',
  'expiry.today': 'It expires today, so you can still take it today.',
  'expiry.day_left': 'It has 1 day left, so you can still take it.',
  'expiry.days_left': 'It has {n} days left, so you can still take it.',
  'expiry.good_month': 'It is good for about one more month.',
  'expiry.good_months': 'It is good for about {n} more months.',
  'expiry.good_year': 'It is good for more than a year.',
  'expiry.good_years': 'It is good for more than {n} years.',
  'qty.pack': 'The pack prints {n} tablets.',
  'unreadable.name': "I can't read the name.",
  'unreadable.expiry': 'The expiry date is not found.',
  'count.visible': 'I can see {n} tablets.',
  'count.visible_one': 'I can see 1 tablet.',
  'count.empty': '{empty} pockets are empty.',
  'count.empty_one': '1 pocket is empty.',
  'count.empty_none': 'None are empty.',
  'count.from_pack': 'The strip holds {total}. I can see {empty} used, so {n} should be left.',
  'count.need_total': 'I can see {empty} used. Show me the side that says how many the strip holds, and I will work out what is left.',
  'count.used_only': 'I can see {empty} used, but I can\'t tell how many are left. Please ask someone to count them.',
  'text.lines': 'It says: {text}.',
  'text.more': 'There is more. Do you want me to go on?',
  'text.none': 'I can\'t read any text on it yet.',
  'text.no_dose': 'Ask me for the dosage separately.',
  'count.show_strip': 'Please show me the entire strip.',
  'count.one_strip': 'I can see more than one strip. Please show me just one.',
  'count.several': 'I can still see more than one strip, so I can\'t count them. Please ask someone to count them.',
  'count.give_up': "I can't count the tablets. Please ask someone to count them.",
  'count.why_unavailable': 'The counting service is not available right now. Please ask someone to count them.',
  'count.turn_strip': "I can't see any tablets. Please show the side where the tablets show through clear plastic, and hold it still in good light.",
  'count.hold_still': 'I got different numbers. Please hold the strip still, in good light.',
  'count.hold_still_light': 'The picture was too blurry. Please hold still and use more light.',
  'count.approx': 'I can see at least {n} tablets, but {unsure} pockets were hard to see, so I can\'t give an exact number. Hold the strip flat in good light and ask me again.',
  'count.approx_one': 'I can see at least {n} tablets, but 1 pocket was hard to see, so I can\'t give an exact number. Hold the strip flat in good light and ask me again.',
  'count.glare': 'Some pockets were hard to see. Please hold the strip flat, tilt it away from any shine, and use good light.',
  'nutrition.rows': 'The label says: {text}.',
  'nutrition.none': "I can't read the nutrition information.",
  'dose.printed': 'The label says: {text}.',
  'dose.none': "I can't read any dosage on this label. I can't advise a dose. Please ask a doctor.",
  'dose.withheld': "The expiry date is not found, so I won't read the dosage. Please ask a doctor.",
  'rec.none': "I can't recommend a medicine. Please consult a doctor or pharmacist.",
  'safety.printed': 'The label says: {text}.',
  'safety.ask': 'Please ask a doctor or pharmacist about it.',
  'safety.cannot_tell': "I can't tell that from this label. Please ask a doctor or pharmacist.",
  'more.said': 'You said you have taken {n}.',
  'more.said_one': 'You said you have taken one.',
  'more.said_some': 'You said you have already taken it.',
  'more.cant_tell': "I can't tell how many are left.",
  'more.advise': "I can't advise how many to take. Please consult a doctor.",
  'took.ack': "I can't advise how many to take. If you feel unwell, get help and contact a doctor.",
  'risk.question': 'Do you understand the risk?',
  'risk.reask': 'About {name}: Do you understand the risk?',
  'risk.ok': 'Okay.',
  'heard.you_said': 'You said: {text}.',
  'unclear.repeat': "I couldn't hear that clearly. Please say it again, or move somewhere quieter.",
  'unclear.label': 'I can read this on the label: {name}.',
  'unclear.no_label': "I can't read the label right now.",
  'confirm.all': 'Do you want to know what this medicine is?',
  'confirm.expiry': 'Do you want to know the expiry date?',
  'confirm.count': 'Do you want to know how many tablets are left?',
  'confirm.dose': 'Do you want to know the dosage printed on the label?',
  'unclear.again': 'Please ask your question again, and show the medicine clearly.',
  'blur.readable': 'I can read: {name}.',
  'blur.move': 'Move the medicine {dir} so I can see it.',
  'blur.slowly': 'Move it slowly.',
  'dir.left': 'left',
  'dir.right': 'right',
  'dir.up': 'up',
  'dir.down': 'down',
  'blur.closer': 'Move the medicine closer to the camera.',
  'blur.farther': 'Move the medicine farther from the camera.',
  'cue.turn_over': 'Please flip the strip over, or turn it sideways, and hold it still.',
  'cue.hold_still': 'Please hold the phone still.',
  'cue.wipe_lens': 'Please wipe the camera lens.',
  'cue.point_camera': 'Please point the camera at the medicine.',
  'photo.countdown': 'Taking a photo in 3, 2, 1.',
  'retry.final': "I can't confirm what is on this label. Please ask someone to check it before you take this medicine.",
  'retry.no_expiry': 'The expiry date of {name} is not found. Please ask someone to check it before you take this medicine.',
  'ack': 'Okay.',
  'scene.offline': "I can't describe surroundings offline.",
  'general.offline': "I can't answer that right now.",
  'cloud.blocked': "I can't answer that. Please ask a doctor or pharmacist.",
  'cloud.text': '{text}',
  'cloud.no_key': 'Cloud key is not set.',
  'finish.first': "Let's finish this first.",
  'paused': 'No problem. Take your time.',
  'lang.changed': 'Okay, I will speak English.',
  'lang.fallback': 'I understand your language, but for now I will answer in Hindi.',
  'torch.unavailable': 'The torch is unavailable on this device.',
  'settings.sample': 'This is how fast I will speak.',
};




// English is always loaded. Every other language is fetched when the user first needs it (see loadReplyText),
// so the first load stays small on a slow network.
export const TEMPLATES = { en };

const LAZY = {
  hi: () => import('./reply-text/hi.js'),
  te: () => import('./reply-text/te.js'),
  kn: () => import('./reply-text/kn.js'),
  bn: () => import('./reply-text/bn.js'),
  gu: () => import('./reply-text/gu.js'),
  ml: () => import('./reply-text/ml.js'),
  mr: () => import('./reply-text/mr.js'),
  od: () => import('./reply-text/od.js'),
  pa: () => import('./reply-text/pa.js'),
  ta: () => import('./reply-text/ta.js'),
};

// Makes sure a language's reply text is loaded. If it cannot be fetched (offline, never used before), replies stay in English
// until the next try; it never throws.
export async function loadReplyText(lang) {
  if (TEMPLATES[lang] || !LAZY[lang]) return;
  try {
    TEMPLATES[lang] = (await LAZY[lang]()).default;
  } catch (error) {
    console.error(error);
  }
}

export function formatDate({ year, month, day }, lang) {
  return new Intl.DateTimeFormat(LANGUAGES[lang].bcp47, { timeZone: 'UTC', year: 'numeric', month: 'long', ...(day ? { day: 'numeric' } : {}) })
    .format(new Date(Date.UTC(year, month - 1, day ?? 1)));
}

export function render({ id, slots = {} }, lang) {
  const table = TEMPLATES[lang] ?? en;
  const values = { ...slots };
  if (slots.month) values.date = formatDate(slots, lang);
  if (slots.purposeKey) values.purpose = table[`purpose.${slots.purposeKey}`];
  if (slots.direction) values.dir = table[`dir.${slots.direction}`];
  // Punctuation that a slot value already ends with is not doubled.
  return table[id].replace(/\{(\w+)\}([.।]?)/g, (_, key, stop) => {
    const value = String(values[key] ?? '');
    return /[.।!?]$/.test(value) ? value : value + stop;
  });
}

export const renderSegments = (segments, lang) => segments.map((s) => render(s, lang)).join(' ');
