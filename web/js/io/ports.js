// The assistant's ports: what it uses to speak, read, wait, call out and draw, built from the app's pieces.
import { REGISTRY } from 'voai-core/language.js';
import { todayFrom } from 'voai-core/expiry.js';
import { postAgent, postCloud } from './api.js';
import { toBase64 } from './vision.js';

// A web page cannot place a call. On a phone this opens the dialer, and the next tap opens it again if blocked.
function dial(number) {
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (phone) {
    window.location.href = `tel:${number}`;
    document.addEventListener('click', (event) => {
      if (!event.target.closest('a, button')) window.location.href = `tel:${number}`;
    }, { once: true });
  }
  return phone;
}

// A soft tone and a notice, so a few seconds of reading do not feel like a freeze.
let toneContext = null;
function readingTone() {
  try {
    toneContext ??= new AudioContext();
    const oscillator = toneContext.createOscillator();
    const gain = toneContext.createGain();
    oscillator.frequency.value = 660;
    gain.gain.value = 0.04;
    oscillator.connect(gain).connect(toneContext.destination);
    oscillator.start();
    oscillator.stop(toneContext.currentTime + 0.12);
  } catch { /* no sound output */ }
}

export const agentFor = (status) => (status.agent
  ? {
    decide: (request) => postAgent({ mode: 'decide', ...request }),
    word: (request) => postAgent({ mode: 'word', ...request }),
    label: (request) => postAgent({ mode: 'label', lang: 'en', ...request }),
  }
  : null);

// `app` holds the app's pieces: camera, vision, tts, stt, log, flags, ui, settings, redraw, prepareVoice, using,
// and getStatus() / getView() / setView(next), because status and view are replaced as the app runs.
// Pieces made later (the speech input) are reached through small wrappers, so they are used only when called.
export function createPorts(app) {
  const { camera, vision, tts, stt, log, flags, ui, settings, redraw, prepareVoice, using } = app;

  async function snapshot() {
    const [frame] = await camera.grabFrames();
    if (!frame) return undefined;
    const full = new OffscreenCanvas(frame.width, frame.height);
    full.getContext('2d').putImageData(new ImageData(frame.data, frame.width, frame.height), 0, 0);
    const scale = Math.min(1, 768 / frame.width);
    const small = new OffscreenCanvas(Math.round(frame.width * scale), Math.round(frame.height * scale));
    small.getContext('2d').drawImage(full, 0, 0, small.width, small.height);
    const blob = await small.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    return toBase64(new Uint8Array(await blob.arrayBuffer()));
  }

  async function readForAnswer(options) {
    flags.reading = true;
    readingTone();
    redraw();
    try {
      return await vision.capture(options);
    } finally {
      flags.reading = false;
      redraw();
    }
  }

  return {
    capture: (options) => readForAnswer(options),
    countTablets: null, // set when the server has a strip model configured
    agent: null, // set when the server has the conversation agent (Sarvam's model) switched on
    say: async (text, lang, onStart) => {
      const started = performance.now();
      const result = await tts.say(text, lang, onStart);
      log({ stage: 'speak', outcome: 'ok', durationMs: Math.round(performance.now() - started), detail: { text, lang, result } });
      if (result === 'end' && flags.noVoice) {
        flags.noVoice = false;
        redraw();
      }
      return result;
    },
    setSpeechLanguage: (lang) => stt.setLanguage(REGISTRY[lang].bcp47),
    stopSpeaking: () => tts.stop(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => performance.now(),
    timer: (ms, fn) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
    today: () => todayFrom(new Date()),
    cloudState: () => ({ enabled: settings.cloudHelp, keyConfigured: app.getStatus().cloud, online: navigator.onLine }),
    cloud: async ({ task, lang, text, image, history }) => postCloud({ task, lang, text, history, imageJpeg: image ? await snapshot() : undefined }),
    dial,
    using,
    panel: (command) => {
      ui.panel = command === 'show_camera' ? 'camera' : 'answer';
      redraw();
    },
    onView: (next) => {
      // While the user is framing the strip, a phone shows the camera first.
      const view = app.getView();
      if (next.screen !== view.screen) ui.panel = ['5c', 'reading'].includes(next.screen) ? 'camera' : 'answer';
      const changedLanguage = next.lang !== view.lang;
      if (changedLanguage) flags.noVoice = false;
      app.setView(next);
      if (changedLanguage) prepareVoice();
      redraw();
    },
    log,
  };
}
