// Reading the label: one camera read, the read loop, a new strip, and counting tablets in the background.
// Part of the assistant (assistant.js): it shares the assistant's `hub` object (state, ports and the other parts).
import { formatDate } from './templates.js';
import { normalise, emptyReading, mergeReading, fieldsFound } from './label.js';
import { seg, complete, partlyRead, countFrom } from './answers.js';

const MAX_CLOUD_READS = 3; // cloud label reads in one read loop
const CLEAN_MS = 5000; // spend this long cleaning frames before asking the user to move anything
const CLEAN_KNOWN_MS = 17000; // longer once the name or expiry is read: the strip is clearly in view (D14)

export function createLabelSession(hub) {
  const { ports, state, stale, today } = hub;

  async function capture(options) {
    const started = ports.now();
    try {
      ports.using('label_reading');
      const result = await ports.capture(options);
      result.reading = await hub.secondReader(result);
      // Every read adds to what is known about the strip, so a name from the front and an expiry from the back add up.
      const known = remembered();
      const reading = mergeReading(known?.reading, result.reading);
      if (known && reading !== result.reading) Object.assign(known, { reading, at: ports.now(), unread: false });
      else {
        state.label = { reading, at: ports.now(), count: undefined, counting: null, countTried: false, countAsked: false };
        if (known) newStrip(); // a different name or expiry: another strip
      }
      if (reading.labelId) state.lastLabel = reading;
      if (reading.name) state.shelf.set(normalise(reading.name), state.label);
      ports.log({ stage: 'label', durationMs: ports.now() - started, outcome: 'ok', turnId: state.turn,
        detail: { name: reading.name, expiry: reading.expiry, ...fieldsFound(reading), turns: result.turns, readMs: result.readMs, text: (result.lines ?? []).flat().map((l) => l?.text).filter(Boolean).join(' | ') } });
      return { ...result, reading };
    } catch (error) {
      ports.log({ stage: 'label', durationMs: ports.now() - started, outcome: 'error', code: error.name, turnId: state.turn });
      return { reading: { ...emptyReading(), lines: [], frame: { width: 1, height: 1 } }, quality: { sharpness: 0, contrast: 0, brightness: 0, motion: 0 } };
    }
  }


  // The remembered label: kept until "start over".
  const remembered = () => state.label;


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
      await hub.speak([seg('look.still', { name: known })]);
    }
    while (!complete(result.reading, today()) && ports.now() - started < budget() && !stale(turn)) {
      result = await capture({ cloud: cloudReads < MAX_CLOUD_READS });
      cloudReads += 1;
    }
    return result;
  }


  const rememberedCount = (label) => (state.label && label.labelId && state.label.reading.labelId === label.labelId ? state.label.count ?? null : null);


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


  // ---------- counting ----------
  const countOnce = async () => (ports.countTablets ? (await ports.countTablets()) ?? null : null);

  const labelNow = (fallback) => state.label?.reading ?? fallback;


  return { capture, remembered, newStrip, readWithBudget, countInBackground, countOnce, labelNow, rememberedCount };
}
