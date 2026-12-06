// The one pipeline for every spoken turn:
// transcript -> language -> command / intent -> camera and label -> safety rules -> screen + speech -> session memory.
// All hardware and network access comes in through `ports`, so whole conversations run in tests.
import { route, namedLanguage, isConfirm, parseCommand, likelyAspect, clean, agrees, confirmsRisk } from './intent.js';
import { MUST_SAY, fromAction, keepsFacts, safeChat, datesIn, numbers } from './agent.js';
import { findEntry, labelKind, loneDateOf } from './entries.js';
import { named, byName, dateIn, asksByDate, asksForList, matchingDate } from './shelf.js';
import { detectLanguage, nextLanguage, LANGUAGES } from './language.js';
import { renderSegments, formatDate } from './templates.js';
import { evaluate, isMedicalAdvice } from './safety.js';
import { classify, monthsLeft, lastValidDay } from './expiry.js';
import { purposeFor } from './ingredients.js';
import { cueFor, isHazy } from './guidance.js';
import { normalise, emptyReading, mergeReading, withModelReading } from './label.js';
import { blankView } from './contract.js';

const MAX_CLOUD_READS = 3; // cloud label reads in one read loop
const CLEAN_MS = 5000; // spend this long cleaning frames before asking the user to move anything
const CLEAN_KNOWN_MS = 17000; // longer once the name or expiry is read: the strip is clearly in view (D14)
const MOVE_WAIT_MS = 3000; // time to move the medicine before the next read
const RISK_WAIT_MS = 8000; // silence after the risk question
const MAX_ATTEMPTS = 3;
const MEMORY_SIZE = 20;
const DIRECTIONS = ['left', 'right', 'up', 'down'];
const TASK_SCREENS = ['reading', '2', '3', '4', '5', '5b', '5c'];
const OWN_CAMERA = ['2', '5', '5b', '5c']; // these already show the camera and their own progress

const seg = (id, slots = {}) => ({ id, slots });
const complete = (label, today) => Boolean(label.name && label.expiry) || classify(label.expiry, today) === 'expired';
const partlyRead = (label) => Boolean(label.name || label.expiry);
const memorable = (intent) => intent.name === 'dose' || (intent.name === 'identify' && ['all', 'expiry', 'composition', 'describe', 'detail'].includes(intent.aspect));
const DOSAGE_LABEL = /^\s*dos(e|age)\b/i;
// The mesh as the model is given it: every entry read, label and value, as printed.
const meshOf = (reading) => (reading?.entries ?? []).slice(0, 40).map((e) => `${e.label}: ${e.value}`.slice(0, 120));

// A spoken brand with its strength, for example "dolo 500", that does not match the label. A year is not a strength.
function namesAnotherMedicine(text, label) {
  if (!label.name) return false;
  const spoken = clean(text).match(/\b(?!(?:tablet|capsule|take|after|about|only|than|year)\b)([a-z]{4,})\s?(?!(?:19|20)\d\d\b)(\d{3,4})\b/);
  return Boolean(spoken) && !normalise(label.name).includes(normalise(spoken[1] + spoken[2]));
}

function relativeExpiry(expiry, today, lang) {
  if (!expiry) return null;
  const format = new Intl.RelativeTimeFormat(LANGUAGES[lang].bcp47, { numeric: 'always' });
  const last = lastValidDay(expiry);
  const days = Math.round((Date.UTC(last.year, last.month - 1, last.day) - Date.UTC(today.year, today.month - 1, today.day)) / 864e5);
  const months = monthsLeft(expiry, today);
  const text = Math.abs(days) < 31 || (days > 0 && months < 1) ? format.format(days, 'day')
    : days > 0 ? format.format(months, 'month') : format.format(Math.round(days / 30.4), 'month');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function tilesFor(label, today, lang, count = null) {
  return {
    name: label.name ?? null,
    expiry: relativeExpiry(label.expiry, today, lang),
    expiryPrinted: label.expiry ? formatDate(label.expiry, lang) : null,
    count: count === null ? null : String(count),
  };
}

function expirySegment(label, today) {
  if (!label.expiry) return seg('unreadable.expiry');
  const months = monthsLeft(label.expiry, today);
  if (classify(label.expiry, today) === 'later' && months >= 1 && months <= 11) {
    return months === 1 ? seg('expiry.in_one') : seg('expiry.in', { n: months });
  }
  return seg('expiry.date', { ...label.expiry });
}

// Asked about the expiry: the printed date, then one plain sentence about what it means.
function expiryAnswer(label, today) {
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
function countFrom(result, label) {
  if (result?.count != null) {
    return { n: result.count, segments: [result.count === 1 ? seg('count.visible_one') : seg('count.visible', { n: result.count })] };
  }
  const total = label?.packCount;
  const empty = result?.empty;
  if (empty == null || !total || empty > total) return null;
  return { n: total - empty, segments: [seg('count.from_pack', { total, empty, n: total - empty })] };
}

// "What is written?": the kept lines, largest letters first, a page at a time. Dosage lines stay out,
// so the dosage keeps its own safety rules.
const DOSAGE_LINE = /\b(dos(e|age)|directed|times (a|per) day|daily|once|twice|thrice|every \d+ ?(hours?|hrs?))\b/i;
const TEXT_PAGE = 8;
function textAnswer(label, start) {
  const all = label?.texts ?? [];
  const lines = all.filter((t) => !DOSAGE_LINE.test(t.text));
  if (!lines.length) return { segments: [seg(all.length ? 'text.no_dose' : 'text.none')], next: null };
  const page = lines.slice(start, start + TEXT_PAGE);
  const segments = [seg('text.lines', { text: page.map((t) => t.text.replace(/[.\s]+$/, '')).join('. ') })];
  if (start === 0 && lines.length < all.length) segments.push(seg('text.no_dose'));
  return { segments, next: start + TEXT_PAGE < lines.length ? start + TEXT_PAGE : null };
}

// What the medicine contains: the printed composition, else the generic name, else the ingredient found.
function compositionSegment(label) {
  if (label.composition) return seg('comp.printed', { text: label.composition });
  if (label.generic) return seg('comp.generic', { text: label.generic });
  if (label.ingredient) return seg('comp.ingredient', { name: label.ingredient });
  return seg('comp.none');
}

function composeMedicine(intent, label, today) {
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

function saidTaken(text) {
  const t = ` ${clean(text)} `;
  if (/ (two|2|do) |दो |రెండు|ಎರಡು/u.test(t)) return seg('more.said', { n: 2 });
  if (/ (one|1|ek) |एक |ఒక|ಒಂದು/u.test(t)) return seg('more.said_one');
  return seg('more.said_some');
}

const DIALOG_SIZE = 12; // turns of the conversation the agent sees when deciding
const WORD_HISTORY = 4; // and when wording a reply: the draft carries the facts
const CLOUD_HISTORY = 4; // cloud questions and answers kept per task
// Not reworded: a countdown timed to the camera, and replies that are already someone's own words.
const PLAIN = new Set(['photo.countdown', 'cloud.text', 'settings.sample', 'torch.unavailable', 'look.still']);

export function createAssistant(ports, { lang = 'en' } = {}) {
  const state = {
    lang, turn: 0, view: blankView(lang), history: [],
    pinned: false, // set once the user names a language: no automatic switching after that
    speechLang: null, // the language speech recognition is set to; null while it detects automatically
    risk: null, // { text, view, name, asked, reasked }
    unclear: 0, // step reached in the noisy-speech ladder
    offer: null, // { aspect } while "Do you want to know ...?" waits for a yes
    task: null, // a retry the user can interrupt and come back to
    again: null, // runs the current question again, if it is paused while the label is being read
    paused: null,
    lastLabel: null, memory: [], cancelTimer: null,
    cloudHistory: { scene: [], general: [] }, // questions and answers sent back as context for follow-ups
    followUp: null, // 'scene' or 'general' right after such an answer: an unmatched question continues it
    told: new Set(), // what has been said about the strip this session: 'all' (what it is), 'expiry', 'count'
    lastVerdict: null, stillTurn: null,
    label: null, // { reading, at, count }: everything read from the strip in front of the camera, gathered across reads
    dialog: [], // the last turns, { role: 'user'|'assistant', text }, for the conversation agent
    heard: '', // what the user said last
    agentDownTurn: null, // a turn on which the agent did not answer: it keeps to the rules and fixed sentences
    switchedTurn: null, // the turn on which a different strip was found; its first answer says so
    modelReads: new Map(), // the model's reading of a label's text, by that text
    shelf: new Map(), // every medicine shown in the session, by name: the label entry itself, so it stays current
  };
  const stale = (turn) => turn !== state.turn;
  const today = () => ports.today();

  function show(patch, { remember = true } = {}) {
    const view = { ...blankView(state.lang), ...patch, lang: state.lang };
    if (remember && view.screen !== state.view.screen && !['1b', '5d', 'reading'].includes(state.view.screen)) state.history.push(state.view);
    state.view = view;
    ports.onView({ ...view });
  }
  const update = (patch) => show({ ...state.view, ...patch }, { remember: false });
  const remember = (role, text) => {
    if (!String(text ?? '').trim()) return;
    state.dialog.push({ role, text: String(text).slice(0, 500) });
    if (state.dialog.length > DIALOG_SIZE) state.dialog.shift();
  };
  const sayText = (text, onStart) => {
    remember('assistant', text);
    ports.using('spoken_replies');
    return ports.say(text, state.lang, onStart);
  };
  const agentOn = () => Boolean(ports.agent) && state.agentDownTurn !== state.turn;

  // What is said, in the model's words when the agent is available. The rules' draft is kept when the model
  // cannot be reached or changes a fact. Dosage and safety answers, and sentences that are only safety
  // sentences, are never sent: they are spoken exactly as the rules give them.
  async function words(segments, kind = null, keep = []) {
    const draft = renderSegments(segments, state.lang);
    if (!agentOn() || ['dose', 'safety'].includes(kind) || segments.every((s) => MUST_SAY.has(s.id) || PLAIN.has(s.id))) return draft;
    // `keep`: sentences spoken word for word as well, such as the offer that ends an answer.
    const mustSay = segments.filter((s) => MUST_SAY.has(s.id) || keep.includes(s)).map((s) => renderSegments([s], state.lang));
    const mesh = meshOf(state.label?.reading);
    const reply = await ports.agent.word({
      lang: state.lang, text: state.heard.slice(0, 500), draft: draft.slice(0, 1500), mustSay, mesh, history: state.dialog.slice(-WORD_HISTORY),
    });
    if (!reply) state.agentDownTurn = state.turn;
    const allowed = numbers(mesh.join(' '));
    return reply?.say && keepsFacts(draft, reply.say, { mustSay, dates: datesIn(segments, state.lang), allowed }) ? reply.say : draft;
  }
  const speak = async (segments, onStart) => sayText(await words(segments), onStart);

  async function prompt(segments, patch) {
    const text = await words(segments);
    show({ ...patch, spoken: text });
    return sayText(text);
  }

  // The landing screen only waits. Before a label is read, move to a screen that shows the camera.
  function look(asked) {
    if (OWN_CAMERA.includes(state.view.screen) && !state.view.final) return;
    show({ screen: 'reading', asked });
  }

  async function capture(options) {
    const started = ports.now();
    try {
      ports.using('label_reading');
      const result = await ports.capture(options);
      result.reading = await secondReader(result);
      // Every read adds to what is known about the strip, so a name from the front and an expiry from the back add up.
      const known = remembered();
      const reading = mergeReading(known?.reading, result.reading);
      if (known && reading !== result.reading) Object.assign(known, { reading, at: ports.now() });
      else {
        state.label = { reading, at: ports.now(), count: undefined, counting: null, countTried: false, countAsked: false };
        if (known) newStrip(); // a different name or expiry: another strip
      }
      if (reading.labelId) state.lastLabel = reading;
      if (reading.name) state.shelf.set(normalise(reading.name), state.label);
      ports.log({ stage: 'label', durationMs: ports.now() - started, outcome: 'ok', turnId: state.turn,
        detail: { name: reading.name, expiry: reading.expiry, turns: result.turns, readMs: result.readMs, text: (result.lines ?? []).flat().map((l) => l?.text).filter(Boolean).join(' | ') } });
      return { ...result, reading };
    } catch (error) {
      ports.log({ stage: 'label', durationMs: ports.now() - started, outcome: 'error', code: error.name, turnId: state.turn });
      return { reading: { ...emptyReading(), lines: [], frame: { width: 1, height: 1 } }, quality: { sharpness: 0, contrast: 0, brightness: 0, motion: 0 } };
    }
  }

  // The remembered label: kept until "start over".
  const remembered = () => state.label;

  // The second reader of a label: Sarvam's model reads the same text, and only what every copy read contains is used
  // (label-image-processing, "Label read by two readers"). The same text is not sent twice.
  async function secondReader(result) {
    const lines = result.reading?.lines ?? [];
    if (!ports.agent?.label || !agentOn() || !lines.length) return result.reading;
    const key = lines.map((l) => l.text).join('|');
    if (!state.modelReads.has(key)) {
      const asked = lines.slice(0, 120).map((l) => ({ text: l.text.slice(0, 200), x: l.box.x, y: l.box.y, w: l.box.w, h: l.box.h }));
      const reply = await ports.agent.label({ lines: asked });
      state.modelReads.set(key, reply?.label ?? null);
      if (state.modelReads.size > 10) state.modelReads.delete(state.modelReads.keys().next().value);
    }
    return withModelReading(result.reading, state.modelReads.get(key), result.copies ?? [lines]);
  }

  // Another strip is in front of the camera. Nothing about the earlier one may mix into what follows: what was
  // told or offered, the last verdict, and the conversation the agent is given (all but the question just asked).
  function newStrip() {
    state.told = new Set();
    state.offer = null;
    state.lastVerdict = null;
    const last = state.dialog.at(-1);
    state.dialog = last?.role === 'user' ? [last] : [];
    state.switchedTurn = state.turn;
  }

  async function readWithBudget(turn) {
    const started = ports.now();
    let result = await capture();
    let cloudReads = 1; // the first read of a loop is a cloud read; after MAX_CLOUD_READS the rest read on the device
    const budget = () => (partlyRead(result.reading) ? CLEAN_KNOWN_MS : CLEAN_MS);
    if (!complete(result.reading, today()) && partlyRead(result.reading) && state.stillTurn !== turn && !stale(turn)) {
      state.stillTurn = turn;
      const known = result.reading.name ?? formatDate(result.reading.expiry, state.lang);
      await speak([seg('look.still', { name: known })]);
    }
    while (!complete(result.reading, today()) && ports.now() - started < budget() && !stale(turn)) {
      result = await capture({ cloud: cloudReads < MAX_CLOUD_READS });
      cloudReads += 1;
    }
    return result;
  }

  // ---------- risk check ----------
  async function askRisk(turn, id = 'risk.question') {
    const risk = state.risk;
    // A "yes" counts only once the question is being heard, not while its audio is still loading.
    const begun = () => {
      if (stale(turn) || state.risk !== risk) return;
      risk.asked = true;
      update({ risk: true });
    };
    const result = await speak([seg(id, { name: risk.name })], begun);
    if (stale(turn) || result === 'cancelled' || state.risk !== risk) return;
    begun(); // if it could not be spoken, the question is still on screen
    state.cancelTimer = ports.timer(RISK_WAIT_MS, () => repeatRisk());
  }

  async function repeatRisk() {
    const risk = state.risk;
    if (!risk) return;
    state.risk = null;
    show({ ...risk.view, risk: false }, { remember: false });
    await sayText(risk.text);
  }

  const rememberedCount = (label) => (state.label && label.labelId && state.label.reading.labelId === label.labelId ? state.label.count ?? null : null);

  // Every answer goes through here: rules first, then screen and speech.
  // What this answer tells, added to a set of told topics.
  function noteTold(told, draft, label, count) {
    if (!draft.medicine || !label || draft.shelf) return;
    if (['all', 'describe'].includes(draft.aspect)) told.add('all');
    if (['all', 'expiry', 'describe'].includes(draft.aspect) && label.expiry) told.add('expiry');
    if (draft.aspect === 'count' && count !== null) told.add('count');
  }

  // The offer that can join this answer's reply: what the medicine is, then the expiry. The count offer has to
  // wait for the count, so it stays a reply of its own (offerNext).
  function readyOffer(draft, verdict, label, count) {
    if (state.risk || state.task || verdict.expired === true || verdict.requiresConfirmation) return null;
    const told = new Set(state.told);
    noteTold(told, draft, label, count);
    const available = { all: Boolean(label?.name), expiry: Boolean(label?.expiry) };
    return ['all', 'expiry'].find((aspect) => available[aspect] && !told.has(aspect)) ?? null;
  }

  async function deliver(draft, label, turn, { asked = null, prefix = [], count = null, offering = false } = {}) {
    const announce = draft.medicine && state.switchedTurn === turn; // only on the turn the switch was found
    const verdict = evaluate(announce ? { ...draft, segments: [seg('strip.different'), ...draft.segments] } : draft, label, today());
    const offer = offering ? readyOffer(draft, verdict, label, count) : null;
    const offerSegment = offer ? seg(`confirm.${offer}`) : null;
    const segments = [...prefix, ...verdict.plan.segments, ...(offerSegment ? [offerSegment] : [])];
    const text = await words(segments, draft.intent, offerSegment ? [offerSegment] : []);
    if (stale(turn)) return;
    const emergency = draft.aspect === 'emergency';
    state.lastVerdict = verdict;
    noteTold(state.told, draft, label, count);
    state.followUp = ['scene', 'general'].includes(draft.intent) ? draft.intent : null;
    const earlier = state.risk;
    const tone = emergency ? 'emergency' : verdict.expired === true ? 'warn' : 'ok';
    show({
      screen: tone === 'ok' ? '3' : '4', tone, asked, spoken: text, dial: emergency ? '108' : null,
      tiles: draft.medicine && label ? tilesFor(label, today(), state.lang, count ?? rememberedCount(label)) : null,
    });
    if (verdict.requiresConfirmation) {
      // A new dosage or expiry answer starts its own check and drops the older one.
      state.risk = { text: renderSegments(verdict.plan.segments, state.lang), view: { ...state.view }, name: label?.name ?? null, asked: false, reasked: false };
    }
    if (offer) state.offer = { aspect: offer, friendly: true }; // so a "yes" to the offer is understood
    const result = await sayText(text);
    if (stale(turn) || result === 'cancelled' || !state.risk) return { offered: Boolean(offer) };
    // Nothing is added to an emergency or an "I feel unwell" answer; an older check waits for the next one.
    const urgent = ['emergency', 'unwell'].includes(draft.aspect);
    if (verdict.requiresConfirmation) await askRisk(turn);
    else if (urgent) return;
    else if (state.risk === earlier && !earlier.reasked) {
      earlier.reasked = true;
      await askRisk(turn, earlier.name ? 'risk.reask' : 'risk.question');
    } else if (state.risk === earlier) await repeatRisk();
  }

  // ---------- medicine answers ----------
  async function finishMedicine(intent, label, turn, ctx) {
    if (namesAnotherMedicine(ctx.text, label)) {
      const spoken = clean(ctx.text).match(/\b([a-z]{4,})\s?(\d{3,4})\b/);
      return spoken ? sayUnseen(`${spoken[1][0].toUpperCase()}${spoken[1].slice(1)} ${spoken[2]}`) : unclearStep(ctx.text, turn, intent.aspect ?? 'dose');
    }
    const key = `${intent.name}/${intent.aspect}/${clean(ctx.text)}`;
    const hit = memorable(intent) && label.labelId ? state.memory.find((m) => m.labelId === label.labelId && m.key === key) : null;
    const draft = hit?.plan ?? composeMedicine({ ...intent, detail: ctx.detail ?? ctx.text }, label, today());
    if (!hit && memorable(intent) && label.labelId) {
      state.memory.push({ labelId: label.labelId, key, plan: draft });
      if (state.memory.length > MEMORY_SIZE) state.memory.shift();
    }
    countInBackground();
    const delivered = await deliver(draft, label, turn, { ...ctx, offering: true });
    if (delivered?.offered) return;
    return offerNext(label, turn);
  }

  // After a plain answer, offer the next thing not yet told: what it is, the expiry, then the count.
  // Only what can be answered on the spot is offered. A count is offered when it is already known, never
  // because a strip model happens to be set up: that offer led to "Please show me the entire strip".
  async function offerNext(label, turn) {
    const verdict = state.lastVerdict;
    const blocked = () => stale(turn) || state.risk || state.task;
    if (blocked() || !verdict || verdict.expired === true || verdict.requiresConfirmation) return;
    const available = { all: Boolean(label?.name), expiry: Boolean(label?.expiry) };
    let next = ['all', 'expiry'].find((aspect) => available[aspect] && !state.told.has(aspect));
    if (!next && !state.told.has('count')) {
      // The offer follows the spoken answer, so a silent count that is still running is worth waiting for.
      if (state.label?.counting) await state.label.counting;
      if (blocked()) return;
      if (typeof state.label?.count === 'number') next = 'count';
    }
    if (!next) return;
    const offer = await words([seg(`confirm.${next}`)]);
    if (blocked()) return;
    state.offer = { aspect: next, friendly: true };
    update({ spoken: `${state.view.spoken} ${offer}` });
    await sayText(offer);
  }

  // Once the label is complete, the tablets are counted without making the user wait: once per strip.
  // Counting again after every answer found nothing new and spent two strip-model calls each time.
  // It runs again only after "I took one", or for a different strip (a new entry).
  function countInBackground() {
    const entry = remembered();
    if (!ports.countTablets || !entry || entry.count !== undefined || entry.counting || entry.countTried) return;
    entry.countTried = true;
    entry.counting = ports.countTablets()
      .then((result) => {
        const counted = countFrom(result, entry.reading);
        if (counted) Object.assign(entry, { count: counted.n, countSegments: counted.segments });
      })
      .catch(() => {})
      .finally(() => { entry.counting = null; });
  }

  async function medicine(intent, turn, ctx) {
    const known = remembered();
    if (known && complete(known.reading, today()) && !namesAnotherMedicine(ctx.text, known.reading)) {
      if (ctx.fromOffer) return finishMedicine(intent, known.reading, turn, ctx); // a "yes" to what was just offered
      // Every medicine question takes one look, so a swapped strip is never answered with the old one's details:
      // a different strip replaces the remembered one, otherwise memory answers. No request to move the strip.
      look(ctx.asked);
      const glance = await capture();
      if (stale(turn)) return;
      if (complete(glance.reading, today())) return finishMedicine(intent, glance.reading, turn, ctx);
      state.task = { intent, ctx, attempt: 0, hazy: false, last: null };
      return retry(state.task, turn, glance);
    }
    look(ctx.asked);
    const first = await readWithBudget(turn);
    if (stale(turn)) return;
    if (complete(first.reading, today())) return finishMedicine(intent, first.reading, turn, ctx);
    state.task = { intent, ctx, attempt: 0, hazy: false, last: null };
    return retry(state.task, turn, first);
  }

  function instruction(cue, label) {
    const readable = label.name ?? (label.expiry ? formatDate(label.expiry, state.lang) : null);
    const segments = readable ? [seg('blur.readable', { name: readable })] : [];
    // What is missing comes first: an expiry date that is not there is "not found", not unreadable. A single
    // unlabelled date is said, but never as the expiry.
    segments.push(seg(label.expiry ? 'unreadable.name' : 'unreadable.expiry'));
    const lone = label.expiry ? null : loneDateOf(label.entries ?? []);
    if (lone) segments.push(seg('expiry.lone', { ...lone }));
    if (DIRECTIONS.includes(cue.action)) {
      segments.push(seg('blur.move', { direction: cue.action }));
      if (cue.slowly) segments.push(seg('blur.slowly'));
    } else {
      segments.push(seg(cue.action === 'closer' || cue.action === 'farther' ? `blur.${cue.action}` : 'cue.turn_over'));
    }
    return { segments, readable };
  }

  // After the last request: the final message, then back to the landing screen. What was read stays remembered.
  async function giveUp(task, turn) {
    state.task = null;
    const known = state.label?.reading;
    const final = known?.name && !known.expiry ? seg('retry.no_expiry', { name: known.name }) : seg('retry.final');
    await prompt([final], { screen: '5b', tone: 'blur', asked: task.ctx.asked, attempt: MAX_ATTEMPTS, attempts: MAX_ATTEMPTS, final: true });
    if (!stale(turn)) show({ screen: '1' }, { remember: false });
  }

  // At most three requests for one question, of any kind: camera fixes first, then moving the medicine.
  async function retry(task, turn, result = null) {
    while (!stale(turn) && state.task === task) {
      if (!result) look(task.ctx.asked);
      const read = result ?? await readWithBudget(turn);
      result = null;
      if (stale(turn)) return;
      if (complete(read.reading, today())) {
        state.task = null;
        return finishMedicine(task.intent, read.reading, turn, task.ctx);
      }
      const cue = cueFor(read.reading, read.quality, { frontCamera: read.frontCamera, previousHazy: task.hazy });
      task.hazy = isHazy(read.quality);
      const isCamera = cue.phase === 'camera';
      // Whatever has been read stays on the card while the rest is asked for.
      const tiles = partlyRead(read.reading) ? tilesFor(read.reading, today(), state.lang) : null;
      const attempts = MAX_ATTEMPTS;
      if (task.attempt >= attempts) return giveUp(task, turn);
      task.attempt += 1;
      if (isCamera) {
        task.last = { segments: [seg(`cue.${cue.action}`)], patch: { screen: task.attempt > 1 ? '5b' : '5', tone: 'blur', asked: task.ctx.asked, cue: cue.action, attempt: task.attempt, attempts, tiles } };
      } else {
        const { segments, readable } = instruction(cue, read.reading);
        task.last = {
          segments,
          patch: { screen: task.attempt === 1 ? '5' : '5b', tone: 'blur', asked: task.ctx.asked, readable, cue: cue.action, attempt: task.attempt, direction: DIRECTIONS.includes(cue.action) ? cue.action : null, attempts, tiles },
        };
      }
      await prompt(task.last.segments, task.last.patch);
      if (stale(turn)) return;
      await ports.sleep(MOVE_WAIT_MS);
    }
  }

  async function takePhoto(turn) {
    const task = state.task;
    const attempts = MAX_ATTEMPTS;
    if (task.attempt < attempts) task.attempt += 1;
    const patch = { screen: '5c', tone: 'blur', asked: task.ctx.asked, attempt: task.attempt, attempts };
    show({ ...patch, countdown: 3, spoken: renderSegments([seg('photo.countdown')], state.lang) });
    const speaking = speak([seg('photo.countdown')]);
    for (const n of [3, 2, 1]) {
      update({ countdown: n });
      await ports.sleep(1000);
      if (stale(turn)) return;
    }
    await speaking;
    const result = await capture();
    if (stale(turn)) return;
    if (!complete(result.reading, today()) && task.attempt >= MAX_ATTEMPTS) return giveUp(task, turn);
    return retry(task, turn, result);
  }

  async function resumeTask(turn) {
    const task = state.task;
    if (task.last) {
      await prompt(task.last.segments, task.last.patch);
      if (stale(turn)) return;
      await ports.sleep(MOVE_WAIT_MS);
    }
    return retry(task, turn);
  }

  // ---------- everything printed ----------
  async function readAll(turn, ctx) {
    let label = remembered()?.reading;
    if (!label?.texts?.length) {
      look(ctx.asked);
      const read = await readWithBudget(turn);
      if (stale(turn)) return;
      label = read.reading;
    }
    const { segments, next } = textAnswer(label, ctx.textStart ?? 0);
    await deliver({ intent: 'identify', aspect: 'text', medicine: true, segments }, label, turn, ctx);
    if (stale(turn) || state.risk || next === null) return;
    const more = await words([seg('text.more')]);
    if (stale(turn) || state.risk) return;
    state.offer = { aspect: 'text', friendly: true, start: next };
    update({ spoken: `${state.view.spoken} ${more}` });
    await sayText(more);
  }

  // ---------- counting ----------
  const countOnce = async () => (ports.countTablets ? (await ports.countTablets()) ?? null : null);
  const labelNow = (fallback) => state.label?.reading ?? fallback;

  async function count(turn, ctx) {
    ports.using('tablet_counting');
    const known = remembered();
    if (known?.counting) await known.counting;
    if (stale(turn)) return;
    if (known && typeof known.count === 'number' && complete(known.reading, today())) {
      // Two strips of one medicine share a name and expiry; only the count tells them apart. A taken tablet
      // clears the remembered count, so a smaller number after "I took one" never lands here.
      const fresh = countFrom(await countOnce(), known.reading);
      if (stale(turn)) return;
      if (fresh && fresh.n !== known.count) {
        state.label = { ...known, at: ports.now(), count: fresh.n, countSegments: fresh.segments, counting: null, countTried: true, countAsked: false };
        newStrip();
      }
      const entry = state.label;
      const n = entry.count;
      const segments = entry.countSegments ?? [n === 1 ? seg('count.visible_one') : seg('count.visible', { n })];
      await deliver({ intent: 'identify', aspect: 'count', medicine: true, segments }, entry.reading, turn, { ...ctx, count: n });
      return offerNext(entry.reading, turn);
    }
    look(ctx.asked);
    const { reading: label } = await capture();
    if (stale(turn)) return;
    let result = await countOnce();
    let counted = countFrom(result, labelNow(label));
    // One request for a strip in a session. Asked again about the same strip, the app has just looked again
    // and answers honestly with no request. With no counter available, asking cannot help at all.
    if (!counted && ports.countTablets && !state.label?.countAsked) {
      if (state.label) state.label.countAsked = true;
      const several = result?.strips > 1;
      // Used cells are seen but not how many the strip holds: read the printed side, then work it out.
      const needTotal = !several && result?.empty != null && !labelNow(label).packCount;
      const request = several ? { cue: 'one_strip', segments: [seg('count.one_strip')] }
        : needTotal ? { cue: 'show_print', segments: [seg('count.need_total', { empty: result.empty })] }
          : { cue: 'show_strip', segments: [seg('count.show_strip')] };
      await prompt(request.segments, { screen: '5', tone: 'blur', asked: ctx.asked, cue: request.cue });
      if (stale(turn)) return;
      await ports.sleep(MOVE_WAIT_MS);
      if (stale(turn)) return;
      if (needTotal) await capture(); // the pack size joins the remembered label
      else result = await countOnce();
      if (stale(turn)) return;
      counted = countFrom(result, labelNow(label));
    }
    if (stale(turn)) return;
    const seen = counted?.n ?? null;
    if (counted && state.label) Object.assign(state.label, { count: counted.n, countSegments: counted.segments });
    const failed = result?.strips > 1 ? seg('count.several')
      : result?.empty != null ? seg('count.used_only', { empty: result.empty }) : seg('count.give_up');
    const segments = counted ? counted.segments : [failed];
    await deliver({ intent: 'identify', aspect: 'count', medicine: true, segments }, labelNow(label), turn, { ...ctx, count: seen });
    if (seen !== null) await offerNext(labelNow(label), turn);
    else if (!stale(turn)) show({ screen: '1' }, { remember: false }); // no count: back to the start
  }

  // ---------- safety events ----------
  // Help first: nothing waits for the camera. The label is read afterwards for a warning or notice.
  async function urgent(aspect, segments, turn, ctx) {
    const known = state.lastLabel;
    const knownWindow = known ? classify(known.expiry, today()) : 'unknown';
    await deliver({ intent: 'safety', aspect, medicine: Boolean(known), segments }, known, turn, ctx);
    if (stale(turn) || knownWindow === 'expired') return;
    // Read again even when a label is known: it may be a different strip by now.
    const { reading: label } = await capture();
    if (stale(turn)) return;
    const window = classify(label.expiry, today());
    const alreadySaid = window === knownWindow && label.labelId === known?.labelId;
    if (!['expired', 'week', 'month'].includes(window) || alreadySaid) return;
    const isExpired = window === 'expired';
    const text = renderSegments([seg(isExpired ? 'warn.expired' : `notice.${window}`)], state.lang);
    update({
      spoken: `${state.view.spoken} ${text}`,
      tiles: tilesFor(label, today(), state.lang),
      ...(isExpired ? { screen: '4', tone: state.view.tone === 'emergency' ? 'emergency' : 'warn' } : {}),
    });
    if (!isExpired) return sayText(text);
    state.risk = { text, view: { ...state.view }, name: label.name, asked: false, reasked: false };
    if (await sayText(text) !== 'cancelled' && !stale(turn)) await askRisk(turn);
  }

  async function safety(intent, turn, ctx) {
    if (intent.aspect === 'emergency') {
      const opened = ports.dial('108');
      return urgent('emergency', [seg('safety.emergency'), seg(opened ? 'dial.trying' : 'dial.manual')], turn, ctx);
    }
    if (intent.aspect === 'unwell') return urgent('unwell', [seg('help.unwell')], turn, ctx);
    const plan = (segments, medicineAnswer = true) => ({ intent: 'safety', aspect: intent.aspect, medicine: medicineAnswer, segments });
    if (intent.aspect === 'which_take') return deliver(plan([seg('rec.none')], false), null, turn, ctx);
    if (['took', 'took_more'].includes(intent.aspect) && state.label) Object.assign(state.label, { count: undefined, countSegments: undefined, countTried: false }); // the strip has changed
    look(ctx.asked);
    const { reading: label } = await capture();
    if (stale(turn)) return;
    if (intent.aspect === 'took') return deliver(plan([seg('took.ack')]), label, turn, ctx);
    if (intent.aspect === 'took_more') {
      const left = countFrom(await countOnce(), label)?.n ?? null;
      if (stale(turn)) return;
      const counted = left === null ? seg('more.cant_tell') : left === 1 ? seg('count.visible_one') : seg('count.visible', { n: left });
      return deliver(plan([saidTaken(ctx.text), counted, seg('more.advise')]), label, turn, { ...ctx, count: left });
    }
    const printed = label.warnings.length
      ? [seg('safety.printed', { text: label.warnings.join('. ') }), seg('safety.ask')]
      : [seg('safety.cannot_tell')];
    return deliver(plan(printed), label, turn, ctx);
  }

  // ---------- cloud: surroundings and general questions only ----------
  async function cloud(intent, turn, ctx) {
    ports.using(intent.name === 'scene' ? 'surroundings' : 'general_questions');
    const offline = intent.name === 'scene' ? 'scene.offline' : 'general.offline';
    const status = ports.cloudState();
    let segment = seg(offline);
    if (status.enabled && status.keyConfigured && status.online) {
      const reply = await ports.cloud({
        task: intent.name, lang: state.lang, text: ctx.text, image: intent.name === 'scene',
        history: [...state.cloudHistory[intent.name]], // a copy; never medicine questions
      });
      if (stale(turn)) return;
      if (reply.text && isMedicalAdvice(reply.text)) segment = seg('cloud.blocked');
      else if (reply.text) {
        segment = seg('cloud.text', { text: reply.text });
        state.cloudHistory[intent.name].push({ question: ctx.text, answer: reply.text });
        if (state.cloudHistory[intent.name].length > CLOUD_HISTORY) state.cloudHistory[intent.name].shift();
      }
    }
    return deliver({ intent: intent.name, aspect: null, medicine: false, segments: [segment] }, null, turn, ctx);
  }

  function answer(intent, turn, ctx) {
    state.again = (next) => answer(intent, next, ctx);
    if (intent.name === 'scene' || intent.name === 'general') return cloud(intent, turn, ctx);
    if (intent.name === 'safety') return safety(intent, turn, ctx);
    if (intent.name === 'identify' && intent.aspect === 'count') return count(turn, ctx);
    if (intent.name === 'identify' && intent.aspect === 'text') return readAll(turn, ctx);
    if (intent.name === 'identify' && intent.aspect === 'nutrition') {
      look(ctx.asked);
      return capture().then(({ reading: label }) => stale(turn) ? null : deliver({
        intent: 'identify', aspect: 'nutrition', medicine: false,
        segments: [label.nutrition.length ? seg('nutrition.rows', { text: label.nutrition.join(', ') }) : seg('nutrition.none')],
      }, label, turn, ctx));
    }
    return medicine(intent, turn, ctx);
  }

  // ---------- unclear speech ----------
  async function unclearStep(text, turn, likely) {
    state.unclear += 1;
    const base = { screen: '2', asked: text || null };
    if (state.unclear === 1) return prompt([seg('unclear.repeat')], { ...base, step: 2 });
    if (state.unclear === 2) {
      look(base.asked);
      const { reading: label } = await capture();
      if (stale(turn)) return;
      const aspect = likely ?? likelyAspect(text);
      const isExpired = classify(label.expiry, today()) === 'expired';
      const segments = label.name
        ? [seg('unclear.label', { name: label.name }), ...(label.expiry ? [seg('expiry.date', { ...label.expiry })] : [seg('unreadable.expiry')])]
        : [seg('unclear.no_label')];
      if (!isExpired) segments.push(seg(aspect ? `confirm.${aspect}` : 'unclear.again'));
      // An expired label goes through the safety rules like any other answer.
      if (isExpired) return deliver({ intent: 'identify', aspect: 'all', medicine: true, segments }, label, turn, { asked: base.asked });
      state.offer = aspect ? { aspect } : null;
      const verdict = evaluate({ intent: 'identify', aspect: 'all', medicine: Boolean(label.name), segments }, label, today());
      return prompt(verdict.plan.segments, { ...base, step: 3, tiles: label.name ? tilesFor(label, today(), state.lang) : null });
    }
    state.offer = null;
    return prompt([seg('unclear.again')], { ...base, step: 3 });
  }

  async function unclear(text, turn) {
    if (state.unclear === 0 && clean(text)) {
      // Cross-check: words that match the label resolve the doubt.
      state.again = (next) => unclear(text, next);
      look(text);
      const { reading: label } = await capture();
      if (stale(turn)) return;
      const heard = clean(text).split(' ');
      if (label.name && clean(label.name).split(' ').some((w) => w.length >= 4 && heard.includes(w))) {
        return answer({ name: 'identify', aspect: 'all' }, turn, { text, asked: text });
      }
    }
    return unclearStep(text, turn);
  }

  // ---------- commands ----------
  const taskOpen = () => Boolean(state.risk || state.task || (!state.view.final && ['reading', '2', '5', '5b', '5c', '5d'].includes(state.view.screen)));

  async function command(name, turn) {
    if (name === 'start_over') {
      Object.assign(state, {
        risk: null, unclear: 0, offer: null, task: null, paused: null, history: [], label: null,
        lastLabel: null, memory: [], cloudHistory: { scene: [], general: [] }, followUp: null, told: new Set(), dialog: [],
        shelf: new Map(),
      });
      return show({ screen: '1' }, { remember: false });
    }
    if (name === 'back') {
      state.task = null;
      state.offer = null;
      const previous = state.history.pop() ?? blankView(state.lang);
      if (previous.screen === '1') state.risk = null;
      return show({ ...previous, risk: false, countdown: null }, { remember: false });
    }
    if (name === 'later') {
      if (!TASK_SCREENS.includes(state.view.screen)) return;
      state.paused = { view: { ...state.view }, task: state.task, again: state.view.screen === 'reading' ? state.again : null };
      state.task = null;
      return prompt([seg('paused')], { screen: '5d' });
    }
    if (name === 'continue') {
      if (!state.paused) return state.task ? resumeTask(turn) : undefined;
      const { view, task, again } = state.paused;
      state.paused = null;
      state.task = task;
      if (task) return resumeTask(turn);
      if (again) return again(turn); // paused while reading: read again and answer the same question
      show({ ...view, risk: false }, { remember: false });
      await sayText(view.spoken);
      if (!stale(turn) && state.risk) await askRisk(turn);
      return;
    }
    if (name === 'take_photo') return state.task ? takePhoto(turn) : unclear('take photo', turn);
    // "next" and "open settings" wait until the task is finished.
    if (taskOpen()) return prompt([seg('finish.first')], { screen: '1b' });
    if (name === 'open_settings') show({ screen: '6' });
  }

  // ---------- the shelf: medicines shown earlier ----------
  const shelfEntries = () => [...state.shelf.values()];
  const nameList = (entries) => entries.map((e) => e.reading.name).join(state.lang === 'en' ? ' and ' : ', ');
  const whenOf = (date) => (date.month ? formatDate({ year: date.year ?? today().year, month: date.month, day: null }, state.lang).replace(date.year ? '' : String(today().year), '').trim() : String(date.year));
  const MEDICINE_ASPECTS = ['all', 'expiry', 'composition', 'describe', 'detail', 'count', 'text'];

  // Which shelf answer, if any, a question is: about an earlier medicine named, about a date, or the list.
  function shelfQuestion(intent, decision, said) {
    const entries = shelfEntries();
    if (decision?.shelf || asksForList(said)) {
      if (asksForList(said) || !dateIn(decision?.detail ?? said)) return (turn, ctx) => shelfList(entries, turn, ctx);
    }
    if ((decision?.shelf || asksByDate(said)) && dateIn(decision?.detail ?? said)) return (turn, ctx) => shelfByDate(entries, dateIn(decision?.detail ?? said), turn, ctx);
    const medicineQuestion = intent.name === 'dose' || intent.name === 'unknown' || (intent.name === 'identify' && MEDICINE_ASPECTS.includes(intent.aspect));
    if (!medicineQuestion) return null;
    const entry = decision?.medicine ? byName(entries, decision.medicine) : named(entries, said);
    if (entry && entry !== state.label) return (turn, ctx) => aboutEarlier(entry, intent.name === 'unknown' ? { name: 'identify', aspect: 'all' } : intent, turn, ctx);
    if (!entry && decision?.medicine) return (turn) => sayUnseen(decision.medicine, turn);
    return null;
  }

  async function aboutEarlier(entry, intent, turn, ctx) {
    const label = entry.reading;
    const about = seg('shelf.about', { name: label.name });
    if (intent.aspect === 'count') {
      const segments = [about, typeof entry.count === 'number' ? seg('count.visible', { n: entry.count }) : seg('shelf.no_count', { name: label.name })];
      return deliver({ intent: 'identify', aspect: 'count', medicine: true, shelf: true, segments }, label, turn, ctx);
    }
    const draft = composeMedicine({ ...intent, detail: ctx.detail ?? ctx.text }, label, today());
    return deliver({ ...draft, shelf: true, segments: [about, ...draft.segments] }, label, turn, ctx);
  }

  function shelfByDate(entries, date, turn, ctx) {
    if (!entries.length) return deliver({ intent: 'identify', aspect: 'shelf', medicine: false, segments: [seg('shelf.empty')] }, null, turn, ctx);
    const found = matchingDate(entries, date);
    const when = whenOf(date);
    const segments = found.length
      ? [seg(date.kind === 'manufactured' ? 'shelf.made' : 'shelf.expires', { names: nameList(found), when })]
      : [seg('shelf.none', { when })];
    return deliver({ intent: 'identify', aspect: 'shelf', medicine: false, segments }, null, turn, ctx);
  }

  function shelfList(entries, turn, ctx) {
    const segments = [entries.length ? seg('shelf.list', { names: nameList(entries) }) : seg('shelf.empty')];
    return deliver({ intent: 'identify', aspect: 'shelf', medicine: false, segments }, null, turn, ctx);
  }

  const sayUnseen = (name) => speak([seg('shelf.unseen', { name })]);

  async function setLanguage(code, turn) {
    state.lang = code;
    state.pinned = true;
    state.speechLang = code;
    ports.setSpeechLanguage?.(code); // recognition is set to the named language
    update({});
    await speak([seg('lang.changed')]);
    if (stale(turn)) return;
    if (state.task) return resumeTask(turn);
    if (state.risk) await askRisk(turn);
  }

  // The model's reading of the utterance: an action, its own checked words, or null to use the keyword rules.
  // It is told what the app is waiting for and whether a label was read, never the label's fields.
  async function decide(said) {
    ports.using('understanding');
    if (!ports.agent) return null;
    const offer = state.offer?.aspect;
    const waitingFor = state.risk?.asked ? 'risk' : offer ? (offer === 'text' ? 'more_text' : 'offer') : state.task ? 'move_medicine' : null;
    const reply = await ports.agent.decide({
      lang: state.lang, text: said.slice(0, 500), waitingFor, ...(waitingFor === 'offer' ? { offer } : {}),
      shelf: shelfEntries().map((e) => e.reading.name).slice(0, 20), labelRead: Boolean(state.label), entryLabels: (state.label?.reading?.entries ?? []).slice(0, 40).map((e) => e.label.slice(0, 60)),
      history: state.dialog.slice(-DIALOG_SIZE),
    });
    if (!reply) {
      state.agentDownTurn = state.turn; // slow or failing: this turn keeps to the rules and fixed sentences
      return null;
    }
    if (reply.action) return fromAction(reply.action);
    return reply.say && safeChat(reply.say, said, state.label?.reading?.name) ? { say: reply.say } : null;
  }

  // The model talking with the user. The risk question still waits for its answer; a move request carries on.
  async function converse(say, turn) {
    if (state.risk) return state.risk.asked ? repeatRisk() : askRisk(turn);
    state.offer = null;
    state.unclear = 0;
    const task = state.task;
    update({ spoken: say });
    await sayText(say);
    if (task && state.task === task && !stale(turn)) return retry(task, turn);
  }

  async function hear({ text = '', sttLang = null, probability = null } = {}) {
    const said = text.trim();
    const name = parseCommand(said);
    // Switching the phone view must not cancel anything that is running.
    if (name === 'show_camera' || name === 'back_to_answer') return ports.panel?.(name);

    const turn = (state.turn += 1);
    ports.stopSpeaking();
    state.cancelTimer?.();
    state.cancelTimer = null;
    if (name) return command(name, turn);

    const named = route(said);
    if (named.name === 'language') return setLanguage(namedLanguage(said), turn);
    // Short Latin-script replies such as "yes" or "Avunu" do not switch the language.
    if (!state.pinned && !isConfirm(said) && (clean(said).split(' ').length > 2 || /[^\u0000-\u007f]/.test(said))) {
      state.lang = nextLanguage(state.lang, detectLanguage(said, sttLang, probability), null);
      // Automatic recognition writes Indian languages in English letters, so once one is found, recognition
      // is set to it and later questions come back in its own script.
      if (state.lang !== 'en' && state.speechLang !== state.lang) {
        state.speechLang = state.lang;
        ports.setSpeechLanguage?.(state.lang);
      }
    }

    // Help comes first: emergency and unwell words never wait for the model.
    const urgent = named.name === 'safety' && ['emergency', 'unwell'].includes(named.aspect);
    const decision = urgent || !said ? null : await decide(said);
    state.heard = said;
    remember('user', said);
    if (stale(turn)) return;
    if (decision?.command) return command(decision.command, turn);
    if (decision?.language) return setLanguage(decision.language, turn);
    if (decision?.say) return converse(decision.say, turn);

    const intent = decision?.intent ?? (decision?.answer ? { name: decision.answer, aspect: null } : named);
    const yes = decision?.answer ? decision.answer === 'yes' : null; // null: judged from the words themselves
    // A medicine shown earlier, named or found by a date, is answered from the shelf without the camera; such a
    // question is a request even when no keyword rule knows it.
    const shelved = shelfQuestion(intent, decision, said);
    const notARequest = !shelved && ['unknown', 'yes', 'no', 'acknowledge'].includes(intent.name);
    if (state.risk) {
      if (state.risk.asked && (yes ?? confirmsRisk(said))) {
        state.risk = null;
        state.unclear = 0;
        show({ screen: '1' });
        await speak([seg('risk.ok')]);
        return;
      }
      if (notARequest) return state.risk.asked ? repeatRisk() : askRisk(turn);
    }

    const ctx = { text: decision?.text ?? said, asked: said || null, prefix: [], ...(decision?.detail ? { detail: decision.detail } : {}) };

    if (state.offer) {
      const { aspect, friendly, start } = state.offer;
      state.offer = null;
      if (yes ?? agrees(said)) {
        state.unclear = 0;
        const wanted = aspect === 'dose' ? { name: 'dose', aspect: null } : { name: 'identify', aspect };
        if (friendly) return answer(wanted, turn, { ...ctx, fromOffer: true, textStart: start });
        return answer(wanted, turn, { ...ctx, prefix: [seg('heard.you_said', { text: said })] });
      }
      if (friendly && notARequest) return speak([seg('offer.declined')]);
      if (notARequest) {
        state.unclear = 3;
        return prompt([seg('unclear.again')], { screen: '2', asked: said, step: 3 });
      }
    }

    // While the app waits for the medicine to move, "okay" or an unclear sound means "read again now".
    if (state.task && notARequest) return retry(state.task, turn);
    if (shelved) {
      state.unclear = 0;
      state.task = null;
      return shelved(turn, ctx);
    }
    if (intent.name === 'unknown' && state.followUp && !state.task && !state.offer) return answer({ name: state.followUp, aspect: null }, turn, ctx);
    // An acknowledgement is answered like a person would, with no label read and no "I couldn't hear".
    if (intent.name === 'acknowledge' || decision?.answer) {
      state.unclear = 0;
      return speak([seg('ack')]);
    }
    if (intent.name === 'unknown' || intent.name === 'yes') return unclear(said, turn);

    // Nothing may come before an emergency or "I feel unwell" instruction.
    const isUrgent = intent.name === 'safety' && ['emergency', 'unwell'].includes(intent.aspect);
    if (state.unclear && !isUrgent) ctx.prefix = [seg('heard.you_said', { text: said.replace(/[.?!]+$/, '') })];
    state.unclear = 0;
    state.task = null;
    state.paused = null;
    return answer(intent, turn, ctx);
  }

  async function allowCloud() {
    if (ports.cloudState().keyConfigured) return true;
    await speak([seg('cloud.no_key')]);
    return false;
  }

  return {
    hear,
    allowCloud,
    say: (id) => speak([seg(id)]),
    view: () => state.view,
    memorySize: () => state.memory.length,
  };
}
