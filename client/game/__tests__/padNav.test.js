/**
 * Controller menu navigation — plain Node:
 *   node client/game/__tests__/padNav.test.js
 */
import assert from 'node:assert/strict';
import {
  PAD_BUTTONS, STICK_DEADZONE, STICK_LABELS, DIRECTIONS, REPEAT_DELAY_MS, REPEAT_INTERVAL_MS,
  heldPadInputs, diffPadInputs, createRepeater, moveFocus, padLegend,
} from '../padNav.js';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ok - ${name}`);
};

const pad = (down = [], axes = [0, 0]) => {
  const buttons = Array(17).fill(false);
  for (const i of down) buttons[i] = true;
  return { buttons, axes };
};

test('each bound button is held as its own command, and nothing else is', () => {
  for (const [index, { command }] of Object.entries(PAD_BUTTONS)) {
    assert.deepEqual([...heldPadInputs(pad([Number(index)])).values()], [command]);
  }
  assert.equal(heldPadInputs(pad([5, 6, 7, 10, 11, 16])).size, 0, 'unbound buttons do nothing');
});

test('the stick counts as a D-pad only past the dead zone, on all four sides', () => {
  const just = STICK_DEADZONE - 0.01;
  assert.equal(heldPadInputs(pad([], [just, -just])).size, 0);
  assert.deepEqual([...heldPadInputs(pad([], [-STICK_DEADZONE, 0])).values()], ['left']);
  assert.deepEqual([...heldPadInputs(pad([], [STICK_DEADZONE, 0])).values()], ['right']);
  assert.deepEqual([...heldPadInputs(pad([], [0, -STICK_DEADZONE])).values()], ['up']);
  assert.deepEqual([...heldPadInputs(pad([], [0, STICK_DEADZONE])).values()], ['down']);
});

test('a held input is pressed once and released once', () => {
  const a = heldPadInputs(pad([0]));
  assert.deepEqual(diffPadInputs(new Map(), a).pressed, [['pad:b0', 'confirm']]);
  assert.deepEqual(diffPadInputs(a, a), { pressed: [], released: [] });
  assert.deepEqual(diffPadInputs(a, new Map()).released, ['pad:b0']);
});

test('a press fires at once; a held direction waits, then repeats at the interval', () => {
  const r = createRepeater();
  const left = heldPadInputs(pad([14]));
  assert.deepEqual(r.step(left, 0), ['left']);
  assert.deepEqual(r.step(left, REPEAT_DELAY_MS - 1), []);
  assert.deepEqual(r.step(left, REPEAT_DELAY_MS), ['left']);
  assert.deepEqual(r.step(left, REPEAT_DELAY_MS + REPEAT_INTERVAL_MS - 1), []);
  assert.deepEqual(r.step(left, REPEAT_DELAY_MS + REPEAT_INTERVAL_MS), ['left']);
});

test('buttons that are not directions never repeat', () => {
  const r = createRepeater();
  const a = heldPadInputs(pad([0]));
  assert.deepEqual(r.step(a, 0), ['confirm']);
  for (let t = 100; t <= 5000; t += 100) assert.deepEqual(r.step(a, t), []);
});

test('releasing and pressing again starts the delay over', () => {
  const r = createRepeater();
  const left = heldPadInputs(pad([14]));
  r.step(left, 0);
  r.step(new Map(), 100);
  assert.deepEqual(r.step(left, 200), ['left']);
  assert.deepEqual(r.step(left, 200 + REPEAT_DELAY_MS - 1), []);
});

test('D-pad left and stick left together fire one move, not two', () => {
  const r = createRepeater();
  const both = heldPadInputs(pad([14], [-1, 0]));
  assert.equal(both.size, 2);
  assert.deepEqual(r.step(both, 0), ['left']);
  assert.deepEqual(r.step(both, REPEAT_DELAY_MS), ['left']);
});

test('a long stall fires one repeat, not a backlog of moves', () => {
  const r = createRepeater();
  const down = heldPadInputs(pad([13]));
  r.step(down, 0);
  assert.deepEqual(r.step(down, 60000), ['down']);
  assert.deepEqual(r.step(down, 60001), []);
});

test('reset forgets what is held', () => {
  const r = createRepeater();
  const a = heldPadInputs(pad([0]));
  r.step(a, 0);
  r.reset();
  assert.deepEqual(r.step(a, 1), ['confirm']);
});

test('moveFocus stops at the edges and does not wrap', () => {
  assert.equal(moveFocus(0, 'left', 3, 6), 0);
  assert.equal(moveFocus(2, 'right', 3, 6), 2);
  assert.equal(moveFocus(1, 'up', 3, 6), 1);
  assert.equal(moveFocus(5, 'down', 3, 6), 5);
  assert.equal(moveFocus(1, 'right', 3, 6), 2);
  assert.equal(moveFocus(4, 'up', 3, 6), 1);
});

test('moveFocus into a short last row lands on its last item', () => {
  // 5 items, 3 columns: row 0 = 0 1 2, row 1 = 3 4
  assert.equal(moveFocus(2, 'down', 3, 5), 4);
  assert.equal(moveFocus(1, 'down', 3, 5), 4);
  assert.equal(moveFocus(4, 'right', 3, 5), 4);
  assert.equal(moveFocus(4, 'down', 3, 5), 4);
});

test('moveFocus on a one-column list, an empty list and a stale index', () => {
  assert.equal(moveFocus(0, 'down', 1, 3), 1);
  assert.equal(moveFocus(2, 'down', 1, 3), 2);
  assert.equal(moveFocus(0, 'right', 1, 3), 0);
  assert.equal(moveFocus(0, 'down', 3, 0), -1);
  assert.equal(moveFocus(9, 'left', 3, 4), 3, 'an index past the end is clamped first');
});

test('legend and table agree both ways', () => {
  const listed = new Set(padLegend().flatMap((row) => row.keys));
  const bound = new Set([...Object.values(PAD_BUTTONS).map((b) => b.label), ...Object.values(STICK_LABELS)]);
  for (const label of bound) assert.ok(listed.has(label), `${label} works but is not in the legend`);
  for (const label of listed) assert.ok(bound.has(label), `${label} is in the legend but does nothing`);
  const labels = Object.values(PAD_BUTTONS).map((b) => b.label);
  assert.equal(new Set(labels).size, labels.length, 'two buttons share a label');
});

test('every direction is bound on the D-pad and the stick, and only directions repeat', () => {
  for (const d of DIRECTIONS) {
    assert.ok(Object.values(PAD_BUTTONS).some((b) => b.command === d), `${d} has no D-pad button`);
    assert.ok(heldPadInputs(pad([], d === 'left' ? [-1, 0] : d === 'right' ? [1, 0] : d === 'up' ? [0, -1] : [0, 1])).has(`pad:stick-${d}`));
  }
  assert.deepEqual([...DIRECTIONS].sort(), ['down', 'left', 'right', 'up']);
});

console.log(`${passed} passed`);
