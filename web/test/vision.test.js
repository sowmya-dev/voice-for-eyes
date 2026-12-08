import test from 'node:test';
import assert from 'node:assert/strict';
import { rotateCopy, unrotate, readOriented, reliableCount, countFrames } from '../js/io/vision.js';

const line = (text, y, h = 30, x = 100, score = 0.95) => ({ text, score, box: { x, y, w: text.length * h * 0.5, h } });
const LABEL = [line('DOLO 650', 40, 60), line('Paracetamol Tablets IP', 120), line('EXP 12/2027', 200)];
const NOISE = [line('|l', 50, 20, 100, 0.6)];
const copies = [{ kind: 'averaged' }, { kind: 'enhanced' }, { kind: 'binarised' }];

// A fake OCR that sees the label only at one quarter turn, and records every read.
function ocrAt(goodTurn) {
  const calls = [];
  const read = async (copy, turn) => {
    calls.push([copy.kind, turn]);
    return turn === goodTurn ? LABEL : NOISE;
  };
  return { read, calls };
}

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

test('Upright strip: no turned copy is read', async () => {
  const ocr = ocrAt(0);
  const { reading } = await readOriented(copies, ocr.read);
  assert.equal(reading.name, 'DOLO 650');
  assert.ok(reading.expiry);
  assert.ok(ocr.calls.every(([, turn]) => turn === 0), JSON.stringify(ocr.calls));
});

test('Upside-down strip: the half turn is found and confirmed by a second copy', async () => {
  const ocr = ocrAt(2);
  const { reading, lines } = await readOriented(copies, ocr.read);
  assert.equal(reading.name, 'DOLO 650');
  assert.deepEqual(reading.expiry, { year: 2027, month: 12, day: null });
  assert.equal(reading.labelId, 'DOLO650|2027-12');
  assert.equal(lines.length, 5, 'three upright copies plus the two at the half turn');
  for (const kind of ['averaged', 'enhanced']) assert.ok(ocr.calls.some(([k, t]) => k === kind && t === 2), kind);
});

test('Sideways strip: a quarter turn either way is found', async () => {
  for (const turn of [1, 3]) {
    const { reading } = await readOriented(copies, ocrAt(turn).read);
    assert.equal(reading.name, 'DOLO 650', `turn ${turn}`);
  }
});

test('Vertical name, horizontal expiry: each field is read at its own turn', async () => {
  const [name, , expiry] = LABEL;
  // Upright, only the expiry reads; the name runs along the strip and reads after a quarter turn.
  const read = async (copy, turn) => (turn === 0 ? [expiry] : turn === 1 ? [name] : NOISE);
  const { reading } = await readOriented(copies, read);
  assert.equal(reading.name, 'DOLO 650');
  assert.deepEqual(reading.expiry, { year: 2027, month: 12, day: null });
  assert.equal(reading.labelId, 'DOLO650|2027-12');
});

test('A name seen at one turn by only one copy is not accepted', async () => {
  const [name, , expiry] = LABEL;
  const read = async (copy, turn) => (turn === 0 ? [expiry] : turn === 1 && copy.kind === 'averaged' ? [name] : NOISE);
  assert.equal((await readOriented(copies, read)).reading.name, null);
});

test('Nothing readable at any turn keeps the upright reading', async () => {
  const ocr = ocrAt(-1);
  const { reading } = await readOriented(copies, ocr.read);
  assert.equal(reading.name, null);
  assert.equal(ocr.calls.filter(([, t]) => t !== 0).length, 3, 'only the averaged copy is tried at each turn');
});

test('Device reading stops once a turn confirms what is missing, and says how many turns it read', async () => {
  const turned = (turn) => ocrAt(turn);
  const upright = await readOriented(copies, turned(0).read);
  assert.equal(upright.turns, 0, 'upright read is enough');
  const first = turned(1);
  const one = await readOriented(copies, first.read);
  assert.equal(one.reading.name, 'DOLO 650');
  assert.equal(one.turns, 1);
  assert.deepEqual([...new Set(first.calls.filter(([, t]) => t !== 0).map(([, t]) => t))], [1], 'turns 2 and 3 are not read');
  const half = turned(2);
  const two = await readOriented(copies, half.read);
  assert.equal(two.turns, 2);
  assert.ok(!half.calls.some(([, t]) => t === 3), 'turn 3 is not read');
});

test('Device reading reads all three turns when none confirms, and the field stays missing', async () => {
  const ocr = ocrAt(-1);
  const result = await readOriented(copies, ocr.read);
  assert.equal(result.turns, 3);
  assert.equal(result.reading.name, null);
});

test('Both fields found at different turns: reading stops after the later one', async () => {
  const [name, , expiry] = LABEL;
  const read = async (copy, turn) => (turn === 1 ? [name] : turn === 2 ? [expiry] : NOISE);
  const { reading, turns } = await readOriented(copies, read);
  assert.equal(reading.name, 'DOLO 650');
  assert.deepEqual(reading.expiry, { year: 2027, month: 12, day: null });
  assert.equal(turns, 2);
});

const strip = { x: 100, y: 100, w: 400, h: 200 };
const size = { width: 1280, height: 720 };
const box = { x: 0, y: 0, w: 1, h: 1 };

test('Full pockets found: the number of full pockets is the count', () => {
  assert.equal(reliableCount({ strip, full: [box, box, box], empty: [box] }, 1, size), 3);
});

test('Strip not fully visible: a strip that reaches the edge of the frame gives no count', () => {
  const full = [box, box, box];
  for (const cut of [{ ...strip, x: 5 }, { ...strip, y: 5 }, { ...strip, x: 880 }, { ...strip, y: 510 }]) {
    assert.equal(reliableCount({ strip: cut, full, empty: [] }, 1, size), null, JSON.stringify(cut));
  }
  assert.equal(reliableCount({ strip: { x: 16, y: 16, w: 1248, h: 688 }, full, empty: [] }, 1, size), 3, 'just inside the margin');
  // Boxes come back in pixels of the picture that was sent; the margin is measured on the camera frame.
  assert.equal(reliableCount({ strip: { x: 10, y: 10, w: 200, h: 100 }, full, empty: [] }, 0.5, size), 3, '10 px in a half-size picture is 20 px in the frame');
  assert.equal(reliableCount({ strip: { x: 50, y: 50, w: 586, h: 100 }, full, empty: [] }, 0.5, size), null, '636 of 640 px wide is the edge of the frame');
});

test('Model without a full-pocket class: no count is accepted', () => {
  assert.equal(reliableCount({ strip, full: [], empty: [box, box] }, 1, size), null);
});

// Colour frames tagged by index; the fake model answers per frame.
const colourFrames = [0, 1, 2].map((i) => ({ i, width: 1280, height: 720, data: new Uint8ClampedArray(4) }));
const pockets = (n) => ({ strip, full: Array(n).fill(box), empty: [] });

test('Counted from colour frames: the two sharpest original frames are sent and agree', async () => {
  const sent = [];
  const { count } = await countFrames(colourFrames, [2, 0, 1], async (f) => { sent.push(f); return pockets(4); });
  assert.equal(count, 4);
  assert.deepEqual(sent.map((f) => f.i), [2, 0]);
  assert.ok(sent.every((f) => f.data instanceof Uint8ClampedArray && f.width === 1280), 'original-size colour frames');
});

test('Frames disagree: no count is accepted', async () => {
  assert.equal((await countFrames(colourFrames, [0, 1], async (f) => pockets(f.i ? 5 : 4))).count, null);
  assert.deepEqual(await countFrames(colourFrames, [0, 1], async () => null), { count: null, empty: null, strips: 0, why: 'unavailable' });
});

// A model with only used-cell detections (no strip, no full pockets): empty pockets must agree too.
const used = (n) => ({ strip: null, full: [], empty: Array(n).fill(box) });

test('Empty pockets agree: reported with no full-pocket count', async () => {
  for (const n of [1, 3, 9]) assert.deepEqual(await countFrames(colourFrames, [0, 1], async () => used(n)), { count: null, empty: n, strips: 0, why: null });
});

test('Empty pockets disagree, or none seen: nothing reported', async () => {
  assert.equal((await countFrames(colourFrames, [0, 1], async (f) => used(f.i ? 2 : 3))).empty, null);
  assert.equal((await countFrames(colourFrames, [0, 1], async () => used(0))).empty, null, 'no empty pocket may mean no strip in view');
  assert.equal((await countFrames(colourFrames, [0, 1], async (f) => (f.i ? null : used(2)))).empty, null);
  assert.deepEqual(await countFrames(colourFrames, [0], async () => used(2)), { count: null, empty: null, strips: 0, why: 'few_frames' }, 'two frames are needed');
});

test('No outline, no count: pills pointed at with no strip outline are not a count', () => {
  assert.equal(reliableCount({ strip: null, full: Array(7).fill(box), empty: [] }, 1, size), null);
});

test('the number of strips a detector outlined is passed on', async () => {
  const several = { strip: null, full: [], empty: [], strips: 2 };
  assert.deepEqual(await countFrames(colourFrames, [0, 1], async () => several), { count: null, empty: null, strips: 2, why: 'nothing_found' });
  assert.equal((await countFrames(colourFrames, [0, 1], async (f) => (f.i ? several : pockets(4)))).strips, 2, 'either frame seeing two is enough');
  assert.equal((await countFrames(colourFrames, [0, 1], async () => pockets(4))).strips, 0, 'a detector that outlines no strips reports none');
  assert.deepEqual(await countFrames(colourFrames, [0, 1], async () => ({ ...pockets(4), strips: 1 })), { count: 4, empty: null, strips: 1, why: null });
});

// A pill_present / no model: the server sends its count, with no strip outline (decision 22).
const marked = (pills, empties) => ({ strip: null, full: Array(pills).fill(box), empty: Array(empties).fill(box), count: pills });

test('Pockets with and without a pill: the pill_present pockets are the count, with no strip outline', async () => {
  assert.deepEqual(await countFrames(colourFrames, [0, 1], async () => marked(6, 4)), { count: 6, empty: 4, strips: 0, why: null });
  assert.equal((await countFrames(colourFrames, [0, 1], async (f) => marked(f.i ? 6 : 5, 4))).count, null, 'the frames must still agree');
});

test('Only empty pockets: 0 is the count', async () => {
  assert.equal((await countFrames(colourFrames, [0, 1], async () => marked(0, 4))).count, 0);
});

test('Browser waits as long as the server: a label read longer than a decide or word call', async () => {
  const { agentWaitMs } = await import('../js/io/api.js');
  assert.equal(agentWaitMs('decide'), 4500);
  assert.equal(agentWaitMs('word'), 4500);
  assert.ok(agentWaitMs('label') > 10000, 'past the 10 s label limit on the server');
});

// ---------- pill-count-flow: Count by vote across frames ----------
const fourFrames = [0, 1, 2, 3].map((i) => ({ i, width: 1280, height: 720, data: new Uint8ClampedArray(4) }));
const asked = (...replies) => { const sent = []; const post = async () => replies[sent.push(1) - 1]; post.sent = sent; return post; };

test('First two frames agree: the count is theirs and no more frames are asked', async () => {
  const post = asked(marked(4, 6), marked(4, 6), marked(9, 0), marked(9, 0));
  const result = await countFrames(fourFrames, [0, 1, 2, 3], post);
  assert.deepEqual([result.count, result.empty, result.why], [4, 6, null]);
  assert.equal(post.sent.length, 2);
});

test('More frames settle a disagreement: 4, 5, 4, 4 gives 4', async () => {
  const post = asked(marked(4, 6), marked(5, 6), marked(4, 6), marked(4, 6));
  assert.equal((await countFrames(fourFrames, [0, 1, 2, 3], post)).count, 4);
  assert.equal(post.sent.length, 4, 'a fourth frame is asked while 4 could still be tied');
});

test('No clear winner: 4, 5, 4, 5 gives no count and says the frames disagree (used pockets that agree still count)', async () => {
  const result = await countFrames(fourFrames, [0, 1, 2, 3], asked(marked(4, 0), marked(5, 0), marked(4, 0), marked(5, 0)));
  assert.equal(result.count, null);
  assert.equal(result.why, 'disagree');
});

test('Frame with no pockets does not vote: 4, none, 4 gives 4 (the second pair is asked together)', async () => {
  const post = asked(marked(4, 6), pockets(0), marked(4, 6), marked(9, 9));
  assert.equal((await countFrames(fourFrames, [0, 1, 2, 3], post)).count, 4);
  assert.equal(post.sent.length, 4, 'two frames, then the next two together');
});

test('Too few usable frames: no count, and the model is not asked', async () => {
  const post = asked(marked(4, 6));
  assert.deepEqual(await countFrames(fourFrames, [2], post), { count: null, empty: null, strips: 0, why: 'few_frames' });
  assert.equal(post.sent.length, 0);
});

test('Empty pockets decided the same way: 6, 7, 6, 6 gives 6 used', async () => {
  const result = await countFrames(fourFrames, [0, 1, 2, 3], asked(used(6), used(7), used(6), used(6)));
  assert.deepEqual([result.count, result.empty, result.why], [null, 6, null]);
});

test('why: the service failing, nothing seen, and a strip cut off', async () => {
  const failed = await countFrames(fourFrames, [0, 1, 2, 3], asked(null, null));
  assert.equal(failed.why, 'unavailable');
  const flaky = await countFrames(fourFrames, [0, 1, 2, 3], asked(marked(4, 0), null, marked(5, 0), null));
  assert.deepEqual([flaky.count, flaky.why], [null, 'unavailable'], 'one lost reply and no winner is a failing service');
  const post = asked(pockets(0), pockets(0), pockets(0), pockets(0));
  assert.equal((await countFrames(fourFrames, [0, 1, 2, 3], post)).why, 'nothing_found');
  assert.equal(post.sent.length, 2, 'two frames that saw nothing are enough');
  const cut = { strip: { x: 0, y: 0, w: 1280, h: 720 }, full: [box, box], empty: [] }; // touches the frame edge: not a whole strip
  const partial = await countFrames(fourFrames, [0, 1, 2, 3], asked(cut, cut, cut, cut));
  assert.deepEqual([partial.count, partial.why], [null, null], 'pockets were seen, so it is neither nothing nor a disagreement');
});

test('Frames disagree on the count but agree on the used pockets: the used pockets are still reported', async () => {
  const result = await countFrames(fourFrames, [0, 1, 2, 3], asked(marked(4, 6), marked(5, 6), marked(4, 6), marked(5, 6)));
  assert.deepEqual([result.count, result.empty, result.why], [null, 6, null], 'the printed-total route can still work it out');
});

test('A reader of every pocket: a zero empty count is voted, so a full strip says none are empty', async () => {
  const full = (n, empty) => ({ strip, full: Array(n).fill(box), empty: Array(empty).fill(box), count: n, emptyKnown: true, strips: 1 });
  const got = await countFrames(colourFrames, [0, 1], async () => full(10, 0));
  assert.deepEqual([got.count, got.empty], [10, 0]);
  const split = await countFrames(colourFrames, [0, 1], async (f) => full(4, f.i ? 3 : 2));
  assert.deepEqual([split.count, split.empty], [4, null], 'frames disagree on empty: the count stands alone');
  const other = await countFrames(colourFrames, [0, 1], async () => pockets(4));
  assert.equal(other.empty, null, 'a detector that does not say zero is not read as zero');
});

test('Frames asked together: both requests are out before either answer, and the next pair only on a disagreement', async () => {
  let open = 0, mostOpen = 0;
  const post = async (f) => { open += 1; mostOpen = Math.max(mostOpen, open); await new Promise((r) => setTimeout(r, 5)); open -= 1; return pockets(4); };
  assert.equal((await countFrames(colourFrames, [0, 1, 2], post)).count, 4);
  assert.equal(mostOpen, 2, 'the two sharpest frames together');
  const sent = [];
  const split = async (f) => { sent.push(f.i); return pockets(f.i === 0 ? 4 : 5); };
  assert.equal((await countFrames([...colourFrames, colourFrames[0]], [0, 1, 2, 0], split)).count, null);
  assert.equal(sent.length, 4, 'a disagreement asks the next two');
  const agreed = [];
  await countFrames(colourFrames, [0, 1, 2], async (f) => { agreed.push(f.i); return pockets(4); });
  assert.equal(agreed.length, 2, 'agreeing frames ask no more');
});

// ---------- approximate reading and the problem (vision-model-pill-count decisions 14 and 15) ----------
const unsure = (pills, empty, n) => ({ strip: null, full: [], empty: [], strips: 1, problem: 'unclear', approx: { pills, empty, unsure: n } });

test('Two frames show the same approximate reading: it is returned with no count, and no more frames are asked', async () => {
  const sent = [];
  const got = await countFrames(colourFrames, [0, 1, 2], async (f) => { sent.push(f.i); return unsure(29, 0, 1); });
  assert.equal(got.count, null);
  assert.deepEqual(got.approx, { pills: 29, empty: 0, unsure: 1 });
  assert.equal(got.problem, 'unclear');
  assert.deepEqual(sent, [0, 1]);
});

test('Approximate readings that differ: nothing approximate, and the next frames are still asked', async () => {
  const frames = [0, 1, 2, 3].map((i) => ({ i, width: 1280, height: 720, data: new Uint8ClampedArray(4) }));
  const sent = [];
  const got = await countFrames(frames, [0, 1, 2, 3], async (f) => { sent.push(f.i); return unsure(25 + f.i, 0, 1); });
  assert.deepEqual(sent, [0, 1, 2, 3]);
  assert.equal(got.approx, undefined);
});

test('A clear count in a later frame pair beats unclear frames', async () => {
  const frames = [0, 1, 2, 3].map((i) => ({ i, width: 1280, height: 720, data: new Uint8ClampedArray(4) }));
  const got = await countFrames(frames, [0, 1, 2, 3], async (f) => (f.i < 2 ? unsure(25 + f.i, 0, 1) : pockets(30)));
  assert.equal(got.count, 30);
  assert.equal(got.approx, undefined);
  assert.equal(got.problem, undefined);
});

test('The most common problem is returned when there is no count; none when no frame names one', async () => {
  const refused = (problem) => ({ strip: null, full: [], empty: [], strips: 0, problem });
  assert.equal((await countFrames(colourFrames, [0, 1, 2], async (f) => refused(f.i === 1 ? 'foil' : 'unclear'))).problem, 'unclear');
  assert.equal((await countFrames(colourFrames, [0, 1], async () => ({ strip: null, full: [], empty: [], strips: 0 }))).problem, undefined);
});
