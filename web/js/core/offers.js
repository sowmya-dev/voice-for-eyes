// The follow-up offer after an answer ("Do you want to know ...?").
// Part of the assistant (assistant.js): it shares the assistant's `hub` object (state, ports and the other parts).
import { seg } from './answers.js';

export function createOffers(hub) {
  const { state, stale, update, sayText } = hub;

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
    const offer = await hub.words([seg(`confirm.${next}`)]);
    if (blocked()) return;
    state.offer = { aspect: next, friendly: true };
    update({ spoken: `${state.view.spoken} ${offer}` });
    await sayText(offer);
  }


  return { noteTold, readyOffer, offerNext };
}
