// Pure helpers for the screens. Plain JS so Node tests can import them.
export const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

// A request made while counting (the entire strip, just one strip, the printed side, the side with the tablets, or holding still) has its own heading
// and none of the label-reading extras. Null for every other cue.
const COUNT_REQUEST_TITLES = { show_strip: 'stripTitle', one_strip: 'oneStripTitle', show_print: 'printTitle', count_clear_side: 'clearSideTitle', count_steady: 'steadyTitle' };
export const countRequestTitle = (view, t) => t[COUNT_REQUEST_TITLES[view.cue]] ?? null;

// Each service the app depends on, with its health check result in words (service-health-checks).
const SERVICE_NAMES = { roboflow: 'Roboflow', google: 'Google Cloud Vision', sarvam: 'Sarvam' };
const STATE_KEYS = { ok: 'serviceOk', down: 'serviceDown', not_set: 'serviceNotSet', unchecked: 'serviceUnchecked' };
export const serviceRows = (health, t) => Object.entries(SERVICE_NAMES)
  .map(([id, name]) => ({ name, state: t[STATE_KEYS[health?.[id]] ?? 'serviceUnchecked'] }));
