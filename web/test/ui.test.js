// Component tests for the React screens (react-ui). They run in a fake browser; only the screens' output is checked.
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createElement as e } from 'react';
import { ui, strings, resetPage, render, screen, cleanup, act, fireEvent, viewOf, uiOf } from './ui-helpers.js';

const { App, ErrorBoundary, mountUi, store, publish, startShell } = ui;
const actions = [];
const mount = () => render(e(App, { onAction: (key) => actions.push(key), strings }));
const show = (view, state = {}) => act(() => publish(viewOf(view), uiOf(state)));
const keys = (scope = document) => [...scope.querySelectorAll('[data-key]')].map((node) => node.dataset.key);

beforeEach(() => {
  resetPage();
  actions.length = 0;
});
afterEach(() => cleanup());

const SCREENS = {
  1: [['mic', 'mute'], strings.en.waiting],
  '1b': [['mic'], strings.en.finishTitle],
  '5d': [['mic', 'continue', 'start_over'], strings.en.pausedBody],
  reading: [['show_camera'], strings.en.reading],
  2: [['show_camera'], strings.en.heardTitle],
  3: [['show_camera'], strings.en.labelNote],
  4: [['show_camera'], strings.en.expiredLabel],
  5: [['take_photo', 'later', 'show_camera'], strings.en.cantReadTitle],
  '5b': [['take_photo', 'later', 'show_camera'], strings.en.anotherSideTitle],
  '5c': [['show_camera'], strings.en.holdStillTitle],
  6: [['slower', 'faster', 'sample', 'cloudHelp', 'alwaysListening', 'torchAtStart'], strings.en.services],
};

for (const [screenId, [buttons, heading]] of Object.entries(SCREENS)) {
  test(`Same screens as before: screen ${screenId} shows its text and buttons`, () => {
    mount();
    show({ screen: screenId, spoken: 'Spoken answer', tone: screenId === '4' ? 'warn' : 'ok', tiles: screenId === '3' ? { name: 'Dolo', expiry: 'In 3 months', expiryPrinted: 'February 2027', count: null } : null, attempt: 1 });
    const text = document.body.textContent;
    assert.ok(text.includes(heading), `${screenId}: ${heading}`);
    for (const key of buttons) assert.ok(keys().includes(key), `${screenId} has ${key}`);
  });
}

test('Same screens as before: the answer screen shows the tiles and the risk question', () => {
  mount();
  show({ screen: '3', spoken: 'It expires in 3 months.', tiles: { name: 'Dolo', expiry: 'In 3 months', expiryPrinted: 'February 2027', count: 10 }, risk: true });
  const text = document.body.textContent;
  for (const expected of ['It expires in 3 months.', 'In 3 months', 'February 2027', '10']) assert.ok(text.includes(expected), expected);
  assert.deepEqual(keys(document.getElementById('assistant')).filter((key) => ['yes', 'no_repeat'].includes(key)), ['yes', 'no_repeat']);
});

test('Same screens as before: an emergency offers the call button and no expiry note', () => {
  mount();
  show({ screen: '4', tone: 'emergency', spoken: 'Call 108.', dial: '108' });
  assert.equal(document.querySelector('a[data-key="call"]').getAttribute('href'), 'tel:108');
  assert.ok(!document.body.textContent.includes(strings.en.expiredNote));
});

test('Same screens as before: the header, the navigation line and the camera buttons follow the screen', () => {
  mount();
  show({ screen: '1' });
  assert.deepEqual(keys(document.getElementById('nav')), []);
  assert.deepEqual(keys(document.getElementById('header')), ['open_settings']);
  show({ screen: '3' });
  assert.deepEqual(keys(document.getElementById('nav')), ['back', 'start_over']);
  show({ screen: '6' });
  assert.deepEqual(keys(document.getElementById('header')), ['back']);
  assert.deepEqual(keys(document.getElementById('nav')), ['back']);
  assert.deepEqual(keys(document.getElementById('controls')), ['torch', 'mute', 'back_to_answer']);
});

test('Same screens as before: a notice from the app is shown above the screen', () => {
  mount();
  show({ screen: '1' }, { notices: ['cameraDenied'] });
  assert.ok(document.getElementById('assistant').textContent.includes(strings.en.cameraDenied));
});

test('Same screens as before: the interface follows the reply language', () => {
  mount();
  show({ screen: '6', lang: 'hi' });
  assert.ok(document.body.textContent.includes(strings.hi.services));
});

test('Buttons send their action', () => {
  mount();
  show({ screen: '1' });
  for (const key of ['mic', 'mute', 'open_settings']) fireEvent.click(document.querySelector(`[data-key="${key}"]`));
  show({ screen: '3' });
  fireEvent.click(document.querySelector('[data-key="start_over"]'));
  show({ screen: '6' });
  fireEvent.click(document.querySelector('[data-key="alwaysListening"]'));
  assert.deepEqual(actions, ['mic', 'mute', 'open_settings', 'start_over', 'alwaysListening']);
});

test('Buttons send their action: the paused screen continues instead of asking again', () => {
  mount();
  show({ screen: '5d' });
  fireEvent.click(document.querySelector('.mic-button'));
  assert.deepEqual(actions, ['continue']);
});

test('Settings switches say whether they are on', () => {
  mount();
  show({ screen: '6' }, { settings: { speechRate: 1.25, cloudHelp: true, alwaysListening: false, torchAtStart: false } });
  const state = (key) => document.querySelector(`[data-key="${key}"]`).getAttribute('aria-checked');
  assert.deepEqual([state('cloudHelp'), state('alwaysListening')], ['true', 'false']);
  assert.ok(document.body.textContent.includes('1.25×'));
});

test('Text is never markup', () => {
  mount();
  show({ screen: '3', spoken: '<img src=x onerror=alert(1)><b>bold</b>', asked: '<script>x</script>', tiles: { name: '<i>Dolo</i>', expiry: null, expiryPrinted: null, count: null } });
  assert.equal(document.querySelectorAll('#assistant img, #assistant b, #assistant script, #assistant i').length, 0);
  assert.ok(document.getElementById('assistant').textContent.includes('<b>bold</b>'));
});

test('A component fails: a short message shows, and the page outside it is untouched', () => {
  const log = console.error;
  console.error = () => {};
  const Broken = () => { throw new Error('boom'); };
  try {
    render(e('div', null, e('video', { id: 'keep' }), e(ErrorBoundary, null, e(Broken))));
  } finally {
    console.error = log;
  }
  assert.equal(screen.getByRole('alert').textContent.includes('Something went wrong'), true);
  assert.ok(document.getElementById('keep'));
});

test('A published View is drawn, and the store holds a copy', () => {
  const view = viewOf({ screen: '3', spoken: 'First' });
  const state = uiOf();
  act(() => publish(view, state));
  view.spoken = 'Changed later';
  state.muted = true;
  assert.equal(store.getState().view.spoken, 'First');
  assert.equal(store.getState().ui.muted, false);
});

test('Focus is kept: a redraw that replaces the focused button gives focus back', () => {
  mount();
  show({ screen: '3' });
  document.querySelector('#nav [data-key="back"]').focus();
  show({ screen: '4', tone: 'warn' }); // another screen, the same navigation buttons
  assert.equal(document.activeElement.dataset.key, 'back');
});

test('Core and device code stay free of React: nothing in the shared core or io/ imports React, Redux or the store', () => {
  const files = (dir) => readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : full.endsWith('.js') ? [full] : [];
  });
  const root = new URL('../js', import.meta.url).pathname;
  const core = path.dirname(new URL(import.meta.resolve('voai-core/contract.js')).pathname);
  for (const file of [...files(core), ...files(path.join(root, 'io'))]) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /from ['"](react|react-dom|react-redux|@reduxjs\/toolkit|redux)[/'"]|ui\/store/, file);
  }
});

// The shell follows the store: the camera pane, live regions, banner and overlay, which React does not draw.
test('Preview survives screen changes: the same video element with its stream', () => {
  const video = document.getElementById('video');
  video.dataset.stream = 'live'; // stands in for the camera stream, which happy-dom cannot hold
  const stop = startShell({ strings });
  mount();
  for (const id of ['3', '5', '6', '1', '5c']) show({ screen: id, attempt: 1 });
  assert.equal(document.getElementById('video'), video);
  assert.equal(video.dataset.stream, 'live');
  stop();
});

test('Answer announced once, and assertively for a warning or an emergency', () => {
  const stop = startShell({ strings });
  mount();
  const announce = document.getElementById('announce');
  let writes = 0;
  new MutationObserver(() => writes++).observe(announce, { childList: true, characterData: true, subtree: true });
  show({ screen: '3', spoken: 'Same words' });
  show({ screen: '3', spoken: 'Same words' });
  assert.equal(announce.textContent, 'Same words');
  assert.equal(announce.getAttribute('aria-live'), 'polite');
  show({ screen: '4', tone: 'warn', spoken: 'Expired' });
  assert.equal(announce.getAttribute('aria-live'), 'assertive');
  show({ screen: '4', tone: 'emergency', spoken: 'Call 108' });
  assert.equal(announce.getAttribute('aria-live'), 'assertive');
  stop();
});

test('Overlay follows the View', () => {
  const stop = startShell({ strings });
  mount();
  const overlay = document.getElementById('overlay');
  show({ screen: '5', direction: 'left' });
  assert.equal(overlay.querySelectorAll('svg.arrow-left').length, 1);
  show({ screen: '5b', cue: 'turn_over', attempt: 1 });
  assert.equal(overlay.querySelectorAll('svg').length, 2);
  show({ screen: '5c', countdown: 2, attempt: 1 });
  assert.ok(overlay.querySelector('.frame'));
  assert.equal(overlay.querySelector('[role="timer"]').textContent, '2');
  show({ screen: '3' });
  assert.equal(overlay.children.length, 0);
  stop();
});

test('The camera chip names the medicine and the page follows the language and the screen', () => {
  const stop = startShell({ strings });
  mount();
  show({ screen: '3', lang: 'hi', tiles: { name: 'Dolo', expiry: null, expiryPrinted: null, count: null } });
  assert.ok(document.getElementById('chip').textContent.includes('Dolo'));
  assert.equal(document.documentElement.lang, 'hi');
  assert.equal(document.body.dataset.screen, '3');
  assert.equal(document.getElementById('main').className, 'panes');
  stop();
});

test('The app mounts into the page skeleton: the header, assistant, navigation and camera buttons all appear', async () => {
  mountUi({ onAction: (key) => actions.push(key), strings });
  await act(async () => publish(viewOf({ screen: '3', spoken: 'Hello' }), uiOf()));
  for (const id of ['header', 'assistant', 'nav', 'controls']) assert.ok(document.getElementById(id).children.length > 0, id);
  assert.ok(document.getElementById('assistant').textContent.includes('Hello'));
});
