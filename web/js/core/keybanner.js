// The "Key not set to perform {operations}" banner (missing-key-banner): which key each step needs,
// and one banner that names every step run without its key, shown for 5 seconds after the latest.

export const KEY_OF = {
  voice_input: 'sarvam',
  understanding: 'sarvam',
  spoken_replies: 'sarvam',
  label_reading: 'google',
  tablet_counting: 'roboflow',
  surroundings: 'openrouter',
  general_questions: 'openrouter',
};

const NAME_OF = {
  voice_input: 'keyOpVoiceInput',
  understanding: 'keyOpUnderstanding',
  spoken_replies: 'keyOpSpokenReplies',
  label_reading: 'keyOpLabelReading',
  tablet_counting: 'keyOpTabletCounting',
  surroundings: 'keyOpSurroundings',
  general_questions: 'keyOpGeneralQuestions',
};

export const BANNER_MS = 5000;

// keys(): the server's yes or no per key; an unknown key (no server) is never treated as missing.
// countKey(): the key tablet counting needs now (the server names it by the chosen detector); default roboflow.
// timer(ms, fn) returns a cancel function. onChange(operations or null) redraws.
export function createKeyBanner({ keys, countKey, timer, onChange }) {
  let shown = null;
  let cancel = null;
  return function using(operation) {
    const key = operation === 'tablet_counting' ? countKey?.() ?? KEY_OF[operation] : KEY_OF[operation];
    if (keys()?.[key] !== false) return;
    if (!shown?.includes(operation)) shown = [...(shown ?? []), operation];
    cancel?.();
    cancel = timer(BANNER_MS, () => {
      shown = null;
      cancel = null;
      onChange(null);
    });
    onChange(shown);
  };
}

// The sentence in the current language, the operations joined the way that language joins a list.
export function bannerText(operations, t, bcp47) {
  const names = new Intl.ListFormat(bcp47, { type: 'conjunction' }).format(operations.map((op) => t[NAME_OF[op]]));
  return t.keyBanner.replace('{operations}', names);
}
