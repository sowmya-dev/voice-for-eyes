// assistant-structure: Shared lists agree. The server and the browser each hold a list; these tests read the
// Python source and fail when the two differ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANGUAGES, REGISTRY } from '../js/core/language.js';
import { TOPICS, COMMANDS } from '../js/core/agent.js';
import { isMedicalAdvice } from '../js/core/safety.js';

const python = (file) => readFileSync(new URL(`../../backend/app/${file}`, import.meta.url), 'utf8');
const list = (text) => [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

test('Languages: the server and the browser name the same ones', () => {
  const server = python('config.py').match(/LANGUAGE_NAMES = \{([^}]*)\}/)[1];
  assert.deepEqual(list(server).filter((_, i) => i % 2 === 0).sort(), Object.keys(LANGUAGES).sort());
  const stt = python('speech.py');
  assert.match(stt, /f"\{code\}-IN" for code in UNDERSTOOD/, 'speech languages come from the same list');
  for (const [code, { bcp47 }] of Object.entries(REGISTRY)) assert.equal(bcp47, `${code}-IN`);
  const understood = python('config.py').match(/UNDERSTOOD = \(([^)]*)\)/)[1];
  assert.deepEqual(list(understood).sort(), Object.keys(REGISTRY).sort(), 'the server understands what the registry lists');
});

test('Actions and topics: the model\'s tool list and the browser know the same ones', () => {
  const agent = python('agent.py');
  const actions = agent.match(/ACTIONS = \{([\s\S]*?)\n\}\n/)[1];
  const topics = list(actions.match(/"read_medicine": \{"topic": \[([\s\S]*?)\]\}/)[1]);
  assert.deepEqual(topics.sort(), Object.keys(TOPICS).sort());
  const commands = list(actions.match(/"app_command": \{"command": \[([^\]]*)\]/)[1]);
  assert.deepEqual(commands.sort(), [...COMMANDS].sort());
  assert.match(actions, /"set_language": \{"language": list\(LANGUAGE_NAMES\)\}/);
});

test('Medical words: both rules hold the core words, in every language', () => {
  const server = python('cloud.py').match(/MEDICAL = re\.compile\(r"(.*)", re\.I\)/)[1];
  const rule = new RegExp(server, 'iu');
  const core = ['dose', 'dosage', 'tablet', 'capsule', 'pill', 'medicine', 'medication', 'paracetamol', '500 mg', 'गोली', 'दवा', 'खुराक', 'మాత్ర', 'మందు', 'ಮಾತ್ರೆ', 'ಔಷಧ', 'ওষুধ', 'ગોળી', 'ഗുളിക', 'औषध', 'ବଟିକା', 'ਦਵਾਈ', 'மாத்திரை'];
  for (const word of core) {
    assert.ok(rule.test(`about the ${word} please`), `the server's rule misses ${word}`);
    assert.ok(isMedicalAdvice(`about the ${word} please`), `the browser's rule misses ${word}`);
  }
  assert.ok(!rule.test('what is around me') && !isMedicalAdvice('A table by the window.'));
});

// ---------- Assistant in separate modules, App wiring in its own module ----------
import { readdirSync } from 'node:fs';

test('Smaller modules: no file of the core logic is over 600 lines', () => {
  const dir = new URL('../js/core/', import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const lines = readFileSync(new URL(file, dir), 'utf8').split('\n').length;
    assert.ok(lines <= 600, `${file} has ${lines} lines`);
  }
});

test('Ports built elsewhere: app.js gets its ports from io/ports.js', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /import \{[^}]*createPorts[^}]*\} from '\.\/io\/ports\.js'/);
  assert.match(app, /const ports = createPorts\(/);
  assert.doesNotMatch(app, /const ports = \{/);
});
