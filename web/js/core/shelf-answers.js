// Questions about medicines shown earlier in the session.
// Part of the assistant (assistant.js): it shares the assistant's `hub` object (state, ports and the other parts).
import { named, byName, dateIn, asksByDate, asksForList, matchingDate } from './shelf.js';
import { formatDate } from './templates.js';
import { seg, composeMedicine } from './answers.js';

export function createShelfAnswers(hub) {
  const { state, today } = hub;

  // ---------- the shelf: medicines shown earlier ----------
  const shelfEntries = () => [...state.shelf.values()];

  const nameList = (entries) => entries.map((e) => e.reading.name).join(state.lang === 'en' ? ' and ' : ', ');

  const whenOf = (date) => (date.month ? formatDate({ year: date.year ?? today().year, month: date.month, day: null }, state.lang).replace(date.year ? '' : String(today().year), '').trim() : String(date.year));

  // Which shelf answer, if any, a question is: about an earlier medicine named, about a date, or the list.
  function shelfQuestion(intent, decision, said) {
    const entries = shelfEntries();
    if (decision?.shelf || asksForList(said)) {
      if (asksForList(said) || !dateIn(decision?.detail ?? said)) return (turn, ctx) => shelfList(entries, turn, ctx);
    }
    if ((decision?.shelf || asksByDate(said)) && dateIn(decision?.detail ?? said)) return (turn, ctx) => shelfByDate(entries, dateIn(decision?.detail ?? said), turn, ctx);
    const medicineQuestion = intent.name === 'dose' || intent.name === 'unknown' || (intent.name === 'identify' && hub.MEDICINE_ASPECTS.includes(intent.aspect));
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
      return hub.deliver({ intent: 'identify', aspect: 'count', medicine: true, shelf: true, segments }, label, turn, ctx);
    }
    const draft = composeMedicine({ ...intent, detail: ctx.detail ?? ctx.text }, label, today());
    return hub.deliver({ ...draft, shelf: true, segments: [about, ...draft.segments] }, label, turn, ctx);
  }


  function shelfByDate(entries, date, turn, ctx) {
    if (!entries.length) return hub.deliver({ intent: 'identify', aspect: 'shelf', medicine: false, segments: [seg('shelf.empty')] }, null, turn, ctx);
    const found = matchingDate(entries, date);
    const when = whenOf(date);
    const segments = found.length
      ? [seg(date.kind === 'manufactured' ? 'shelf.made' : 'shelf.expires', { names: nameList(found), when })]
      : [seg('shelf.none', { when })];
    return hub.deliver({ intent: 'identify', aspect: 'shelf', medicine: false, segments }, null, turn, ctx);
  }


  function shelfList(entries, turn, ctx) {
    const segments = [entries.length ? seg('shelf.list', { names: nameList(entries) }) : seg('shelf.empty')];
    return hub.deliver({ intent: 'identify', aspect: 'shelf', medicine: false, segments }, null, turn, ctx);
  }


  const sayUnseen = (name) => hub.speak([seg('shelf.unseen', { name })]);


  return { shelfEntries, shelfQuestion, sayUnseen };
}
