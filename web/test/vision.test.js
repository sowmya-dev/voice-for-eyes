// The camera work that stays in the web app: turning pixels, and how long the browser waits for the server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { unrotate } from 'voai-core/reading.js';
import { rotateCopy } from '../js/io/vision.js';

test('rotateCopy turns pixels clockwise and unrotate maps points back', () => {
  const width = 4;
  const height = 3;
  const data = new Uint8ClampedArray(width * height * 4);
  data.set([255, 0, 0, 255], (1 * width + 3) * 4); // marked pixel at x=3, y=1
  for (const turn of [1, 2, 3]) {
    const turned = rotateCopy({ kind: 'enhanced', scale: 2, width, height, data }, turn);
    assert.equal(turned.scale, 2);
    assert.deepEqual([turned.width, turned.height], turn % 2 ? [height, width] : [width, height]);
    const at = turned.data.findIndex((v, i) => i % 4 === 0 && v === 255) / 4;
    const p = unrotate({ x: (at % turned.width) + 0.5, y: Math.floor(at / turned.width) + 0.5 }, turn, width, height);
    assert.deepEqual([p.x, p.y], [3.5, 1.5], `turn ${turn}`);
  }
});

test('Browser waits as long as the server: a label read longer than a decide or word call', async () => {
  const { agentWaitMs } = await import('../js/io/api.js');
  assert.equal(agentWaitMs('decide'), 4500);
  assert.equal(agentWaitMs('word'), 4500);
  assert.ok(agentWaitMs('label') > 10000, 'past the 10 s label limit on the server');
});
