// speaker-labels and Interruption: what the web app sends to /ws/stt and does with what comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createStt } from '../js/io/stt.js';

const sockets = [];
class Socket {
  static OPEN = 1;
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    sockets.push(this);
  }
  send() {}
  close() {
    this.readyState = 3;
  }
}
const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true });
define('WebSocket', Socket);
define('location', new URL('https://app.example/'));
define('navigator', { mediaDevices: { getUserMedia: async () => ({}) } });
define('AudioContext', class {
  audioWorklet = { addModule: async () => {} };
  createMediaStreamSource = () => ({ connect() {} });
  resume = async () => {};
  suspend = async () => {};
});
define('AudioWorkletNode', class {
  port = {};
});

async function listening() {
  sockets.length = 0;
  const finals = [];
  const stt = createStt({ onPartial() {}, onFinal: (u) => finals.push(u), onState() {} });
  await stt.listen();
  const say = (message) => sockets.at(-1).onmessage({ data: JSON.stringify(message) });
  return { stt, finals, say };
}

const voicesOf = (socket) => socket.url.searchParams.get('voices');

test('the stream carries one random id for the whole page, also after a reconnect', async () => {
  const { stt } = await listening();
  const first = voicesOf(sockets[0]);
  assert.match(first, /^[A-Za-z0-9_-]{16,64}$/);
  stt.setLanguage('te-IN');
  assert.equal(sockets.length, 2);
  assert.equal(voicesOf(sockets[1]), first);
  await listening(); // a new page
  assert.notEqual(voicesOf(sockets[0]), first);
});

test('the label the server gives is passed on with the utterance', async () => {
  const { finals, say } = await listening();
  say({ event: 'transcript.final', text: 'what is this', speaker: '2' });
  say({ event: 'transcript.final', text: 'and this' });
  assert.deepEqual(finals.map((u) => u.speaker), ['2', undefined]);
});

test('speech is not stopped when someone starts to talk: the core decides', async () => {
  const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  const onPartial = app.slice(app.indexOf('onPartial:'), app.indexOf('onFinal:'));
  assert.ok(onPartial.length > 0);
  assert.ok(!onPartial.includes('tts.stop'), onPartial);
});
