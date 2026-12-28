/**
 * Menu navigation on a game controller (the Gamepad API "standard" layout) for the
 * planning screen: the shop row, the bench list and the buttons around them.
 *
 * One table says which button does what, and the legend a player reads is built from
 * the same table, so a binding cannot work without being listed or be listed without
 * working (padNav.test.js). Everything here is pure: the caller polls the pad once per
 * frame, passes a snapshot and a clock reading, and gets back the commands to run.
 *
 *   snapshot = { buttons: boolean[], axes: number[] }
 */

/** Standard-mapping button index -> what it does. */
export const PAD_BUTTONS = {
  0: { label: 'A', command: 'confirm' },
  1: { label: 'B', command: 'back' },
  2: { label: 'X', command: 'reroll' },
  9: { label: 'Start', command: 'ready' },
  12: { label: 'D-pad ↑', command: 'up' },
  13: { label: 'D-pad ↓', command: 'down' },
  14: { label: 'D-pad ←', command: 'left' },
  15: { label: 'D-pad →', command: 'right' },
};

/** The left stick works as a D-pad past this deflection (0 to 1). */
export const STICK_DEADZONE = 0.5;

/** Left stick directions, as the commands the D-pad gives. Menus can use all four. */
export const STICK_LABELS = { up: 'Stick ↑', down: 'Stick ↓', left: 'Stick ←', right: 'Stick →' };

/** Only these commands repeat while held. A held A must not confirm twice. */
export const DIRECTIONS = ['up', 'down', 'left', 'right'];

/** A held direction waits this long, then repeats at this rate (milliseconds). */
export const REPEAT_DELAY_MS = 400;
export const REPEAT_INTERVAL_MS = 120;

/** Every input held right now, as `id -> command`. Ids are stable between frames. */
export function heldPadInputs(pad) {
  const held = new Map();
  for (const [index, { command }] of Object.entries(PAD_BUTTONS)) {
    if (pad.buttons[Number(index)]) held.set(`pad:b${index}`, command);
  }
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  if (x <= -STICK_DEADZONE) held.set('pad:stick-left', 'left');
  if (x >= STICK_DEADZONE) held.set('pad:stick-right', 'right');
  if (y <= -STICK_DEADZONE) held.set('pad:stick-up', 'up');
  if (y >= STICK_DEADZONE) held.set('pad:stick-down', 'down');
  return held;
}

/** What changed between two frames. A held input is neither pressed nor released again. */
export function diffPadInputs(prev, next) {
  const pressed = [];
  const released = [];
  for (const [id, command] of next) if (!prev.has(id)) pressed.push([id, command]);
  for (const id of prev.keys()) if (!next.has(id)) released.push(id);
  return { pressed, released };
}

/**
 * A repeater turns frames into commands. A new press fires at once; a held direction
 * fires again after `delayMs` and then every `intervalMs`. At most one repeat per input
 * per frame, so a stalled tab does not replay a backlog of moves when it wakes. Two inputs
 * that mean the same command on the same frame (D-pad left and stick left) fire it once.
 *
 *   const repeater = createRepeater();
 *   const commands = repeater.step(heldPadInputs(snapshot), performance.now());
 */
export function createRepeater({ delayMs = REPEAT_DELAY_MS, intervalMs = REPEAT_INTERVAL_MS } = {}) {
  let prev = new Map();
  const nextAt = new Map(); // id -> when the held direction fires again

  return {
    step(held, now) {
      const { pressed, released } = diffPadInputs(prev, held);
      const fired = [];
      for (const id of released) nextAt.delete(id);
      for (const [id, command] of pressed) {
        fired.push(command);
        if (DIRECTIONS.includes(command)) nextAt.set(id, now + delayMs);
      }
      for (const [id, command] of held) {
        if (!nextAt.has(id) || pressed.some(([p]) => p === id)) continue;
        if (now >= nextAt.get(id)) {
          fired.push(command);
          nextAt.set(id, now + intervalMs);
        }
      }
      prev = held;
      return [...new Set(fired)];
    },
    /** Forget what is held, e.g. when the screen changes and a held button should not carry over. */
    reset() {
      prev = new Map();
      nextAt.clear();
    },
  };
}

/**
 * Move focus one step on a grid of `count` items laid out `cols` to a row (a row of one
 * column is a plain list). Focus stops at the edges instead of wrapping, so a held
 * direction cannot spin past the end. Down into a shorter last row lands on its last item.
 * @returns {number} the new index, or the same index when there is nowhere to go
 */
export function moveFocus(index, direction, cols, count) {
  if (count <= 0) return -1;
  const at = Math.min(Math.max(index, 0), count - 1);
  const col = at % cols;
  switch (direction) {
    case 'left':
      return col > 0 ? at - 1 : at;
    case 'right':
      return col < cols - 1 && at + 1 < count ? at + 1 : at;
    case 'up':
      return at - cols >= 0 ? at - cols : at;
    case 'down': {
      if (at + cols < count) return at + cols;
      const lastRowStart = Math.floor((count - 1) / cols) * cols;
      return at < lastRowStart ? count - 1 : at;
    }
    default:
      return at;
  }
}

const DOES = {
  up: 'Move',
  down: 'Move',
  left: 'Move',
  right: 'Move',
  confirm: 'Pick / buy',
  back: 'Back',
  reroll: 'Reroll the shop',
  ready: 'Ready',
};

/** The controller key, built from the table above. */
export function padLegend() {
  const rows = new Map();
  const add = (does, label) => rows.set(does, [...(rows.get(does) ?? []), label]);
  for (const { label, command } of Object.values(PAD_BUTTONS)) add(DOES[command], label);
  for (const label of Object.values(STICK_LABELS)) add(DOES.up, label);
  return [...rows].map(([does, keys]) => ({ keys, does }));
}
