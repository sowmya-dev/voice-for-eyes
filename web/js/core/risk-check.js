// The risk question after a dosage or expiry answer, and its repeat.
// Part of the assistant (assistant.js): it shares the assistant's `hub` object (state, ports and the other parts).
import { seg } from './answers.js';

const RISK_WAIT_MS = 8000; // silence after the risk question

export function createRiskCheck(hub) {
  const { ports, state, stale, show, update, sayText } = hub;

  // ---------- risk check ----------
  async function askRisk(turn, id = 'risk.question') {
    const risk = state.risk;
    // A "yes" counts only once the question is being heard, not while its audio is still loading.
    const begun = () => {
      if (stale(turn) || state.risk !== risk) return;
      risk.asked = true;
      update({ risk: true });
    };
    const result = await hub.speak([seg(id, { name: risk.name })], begun);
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


  return { askRisk, repeatRisk };
}
