// First-load budget (react-ui): the app's JavaScript, gzipped, may not be larger than it was before the React port.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { buildApp, checkBudget } from '../app-build.js';

const out = path.join(import.meta.dirname, '../node_modules/.cache/voai-app-build');
const built = await buildApp(out);
const budget = JSON.parse(readFileSync(new URL('../size-budget.json', import.meta.url))).firstLoadGzipBytes;

test('Within the budget: first-load JavaScript is no larger than the recorded budget', async () => {
  assert.ok(built.firstLoadGzipBytes <= budget, `${built.firstLoadGzipBytes} > ${budget}`);
  assert.equal(await checkBudget(built.firstLoadGzipBytes), budget);
});

test('Production build: no development build of React or Redux is in the bundle', () => {
  for (const file of readdirSync(out).filter((name) => name.endsWith('.js'))) {
    const code = readFileSync(path.join(out, file), 'utf8');
    assert.doesNotMatch(code, /react-dom-client\.development|Download the React DevTools|Invariant failed: .*redux/i, file);
  }
});

test('Over the budget: the check fails and names the size and the budget', async () => {
  await assert.rejects(checkBudget(budget + 1), (error) => error.message.includes(String(budget + 1)) && error.message.includes(String(budget)) && /1 over/.test(error.message));
});

test('Files the page loads by a fixed path are in the build: the microphone worklet', () => {
  const loaded = readFileSync(new URL('../js/io/stt.js', import.meta.url), 'utf8').match(/addModule\('\/js\/([^']+)'\)/)[1];
  assert.ok(readFileSync(path.join(out, loaded), 'utf8').includes('registerProcessor'), loaded);
});

test('Later languages are separate files: the first load does not carry their reply text', () => {
  const files = readdirSync(out).filter((name) => name.endsWith('.js'));
  assert.ok(files.length > 3, files.join());
  const entry = readFileSync(path.join(out, 'app.js'), 'utf8');
  assert.doesNotMatch(entry, /நான் இந்த வேகத்தில் பேசுவேன்/);
});
