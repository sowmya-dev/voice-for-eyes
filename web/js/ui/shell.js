// The parts of the page that React does not draw: the camera pane (the preview is never touched, so it keeps running on every screen),
// the screen-reader live regions, the key banner and the overlay. It follows the store.
import { store } from './store.js';
import { fill } from './helpers.js';
import { iconNode } from './icons.js';
import { bannerText } from 'voai-core/keybanner.js';
import { LANGUAGES } from 'voai-core/language.js';

const $ = (id) => document.getElementById(id);
const div = (className, text, role) => {
  const node = document.createElement('div');
  node.className = className;
  if (text !== undefined) node.textContent = text;
  if (role) node.setAttribute('role', role);
  return node;
};

function chipText(view, ui, t) {
  if (view.screen === 'reading') return t.reading;
  if (view.screen === '4' && view.tiles?.expiryPrinted && view.tone === 'warn') return fill(t.chipExpiry, { date: view.tiles.expiryPrinted });
  if (view.screen === '5c') return t.chipPhoto;
  if (['5', '5b'].includes(view.screen) && view.attempt) return fill(t.chipAttempt, { n: view.attempt });
  if (view.tiles?.name) return fill(t.chipName, { name: view.tiles.name });
  return ui.cameraState === 'on' ? t.cameraOn : t.cameraOff;
}

function overlayNodes(view) {
  const nodes = [];
  if (view.screen === '5' && view.direction) nodes.push(iconNode(view.direction, 56, `arrow arrow-${view.direction}`));
  if (view.screen === '5b' && view.cue === 'turn_over' && !view.final) nodes.push(iconNode('flip', 72, 'arrow arrow-left'), iconNode('rotate', 72, 'arrow arrow-right'));
  if (view.screen === '5c') {
    nodes.push(div('frame'));
    if (view.countdown) nodes.push(div('countdown', String(view.countdown), 'timer'));
  }
  return nodes;
}

// The banner keeps its text while it slides away; the status line empties, so a later banner is announced again.
function keyBanner(view, ui, t) {
  const text = ui.banner ? bannerText(ui.banner, t, LANGUAGES[view.lang].bcp47) : '';
  const banner = $('keyBanner');
  banner.classList.toggle('shown', Boolean(text));
  if (text) banner.textContent = text;
  if ($('keyStatus').textContent !== text) $('keyStatus').textContent = text;
}

export function startShell({ strings }) {
  const apply = () => {
    const { view, ui } = store.getState();
    const t = strings[view.lang] ?? strings.en;
    const home = ['1', '1b', '5d'].includes(view.screen);
    document.documentElement.lang = view.lang;
    document.body.dataset.screen = view.screen;
    document.body.dataset.panel = ui.panel;
    $('main').className = home ? 'home' : view.screen === '6' ? 'settings' : 'panes';
    $('camera').setAttribute('aria-label', t.cameraLabel);
    $('camera').classList.toggle('warn', view.tone === 'warn' || view.tone === 'emergency');
    $('chip').textContent = chipText(view, ui, t);
    $('overlay').replaceChildren(...overlayNodes(view));
    $('assistant').setAttribute('aria-label', t.assistantLabel);
    $('nav').setAttribute('aria-label', t.voiceNav);
    // One persistent live region, so each new answer is announced once.
    const announce = $('announce');
    announce.setAttribute('aria-live', view.tone === 'warn' || view.tone === 'emergency' ? 'assertive' : 'polite');
    if (announce.textContent !== view.spoken) announce.textContent = view.spoken;
    keyBanner(view, ui, t);
  };
  apply();
  return store.subscribe(apply);
}
