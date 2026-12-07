// The assistant's model calls: wording a reply, deciding what an utterance means, and the model's second reading of a label.
// Part of the assistant (assistant.js): it shares the assistant's `hub` object (state, ports and the other parts).
import { MUST_SAY, fromAction, keepsFacts, safeChat, datesIn, numbers } from './agent.js';
import { renderSegments } from './templates.js';
import { withModelReading } from './label.js';
import { meshOf } from './answers.js';

const DIALOG_SIZE = 12; // turns of the conversation the agent sees when deciding
const WORD_HISTORY = 4; // and when wording a reply: the draft carries the facts
const PLAIN = new Set(['photo.countdown', 'cloud.text', 'settings.sample', 'torch.unavailable', 'look.still']);

export function createAgentClient(hub) {
  const { ports, state, show, sayText, agentOn } = hub;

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


  // The model's reading of the utterance: an action, its own checked words, or null to use the keyword rules.
  // It is told what the app is waiting for and whether a label was read, never the label's fields.
  async function decide(said) {
    ports.using('understanding');
    if (!ports.agent) return null;
    const offer = state.offer?.aspect;
    const waitingFor = state.risk?.asked ? 'risk' : offer ? (offer === 'text' ? 'more_text' : 'offer') : state.task ? 'move_medicine' : null;
    const reply = await ports.agent.decide({
      lang: state.lang, text: said.slice(0, 500), waitingFor, ...(waitingFor === 'offer' ? { offer } : {}),
      shelf: hub.shelfEntries().map((e) => e.reading.name).slice(0, 20), labelRead: Boolean(state.label) && !state.label.unread, entryLabels: (state.label?.reading?.entries ?? []).slice(0, 40).map((e) => e.label.slice(0, 60)),
      history: state.dialog.slice(-DIALOG_SIZE),
    });
    if (!reply) {
      state.agentDownTurn = state.turn; // slow or failing: this turn keeps to the rules and fixed sentences
      return null;
    }
    if (reply.action) return fromAction(reply.action);
    return reply.say && safeChat(reply.say, said, state.label?.reading?.name) ? { say: reply.say } : null;
  }


  return { words, speak, prompt, decide, secondReader };
}
