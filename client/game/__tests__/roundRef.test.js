/**
 * Round referee + hit-stop tests: plain Node, no framework.
 *   node client/game/__tests__/roundRef.test.js
 *
 * The referee ends a round on a sim tick (never on the wall clock); hit-stop
 * only ever holds the wall clock.
 */
import assert from 'node:assert/strict';
import { createReferee, verdict, randomSeed, REGULATION_TICKS, OVERTIME_TICKS, SUBSTEP } from '../roundRef.js';
import { REGULATION_SIM_SECONDS, OT_SIM_SECONDS } from '../roundClock.js';
import { hitStopFor, FEEL } from '../../fx/feel.js';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`  ok - ${name}`);
};

test('tick budgets come from the round clock', () => {
  assert.equal(REGULATION_TICKS, Math.round(REGULATION_SIM_SECONDS / SUBSTEP));
  assert.equal(OVERTIME_TICKS, Math.round(OT_SIM_SECONDS / SUBSTEP));
});

test('a decided game ends exactly on the last regulation tick', () => {
  const ref = createReferee({ regulationTicks: 10, overtimeTicks: 5 });
  for (let i = 1; i < 10; i++) assert.equal(ref.afterTick(2, 0), 'play');
  assert.equal(ref.afterTick(2, 0), 'final');
  assert.equal(ref.tick, 10);
  assert.equal(ref.overtime, false);
});

test('tied at the horn goes to overtime; the first basket ends it on that tick', () => {
  const ref = createReferee({ regulationTicks: 10, overtimeTicks: 5 });
  for (let i = 1; i < 10; i++) ref.afterTick(1, 1);
  assert.equal(ref.afterTick(1, 1), 'overtime');
  assert.equal(ref.afterTick(1, 1), 'overtime');
  assert.equal(ref.afterTick(1, 3), 'final');
  assert.equal(ref.tick, 12);
  assert.equal(verdict(1, 3), 'loss');
});

test('still tied after overtime is final, and a home loss', () => {
  const ref = createReferee({ regulationTicks: 4, overtimeTicks: 3 });
  let call;
  do call = ref.afterTick(0, 0); while (call !== 'final');
  assert.equal(ref.tick, 7);
  assert.equal(verdict(0, 0), 'loss');
});

test('after final, more ticks change nothing', () => {
  const ref = createReferee({ regulationTicks: 2, overtimeTicks: 0 });
  ref.afterTick(1, 0);
  ref.afterTick(1, 0);
  assert.equal(ref.afterTick(5, 9), 'final');
  assert.equal(ref.tick, 2);
});

test('the clock counts down the current period in sim seconds', () => {
  const ref = createReferee({ regulationTicks: 60, overtimeTicks: 30 });
  assert.equal(ref.simSecondsLeft(), 60 * SUBSTEP);
  for (let i = 0; i < 60; i++) ref.afterTick(0, 0);
  assert.equal(ref.overtime, true);
  assert.ok(Math.abs(ref.simSecondsLeft() - 30 * SUBSTEP) < 1e-12);
});

test('seeds are non-zero 32-bit integers (0 means unpredictable to the engine)', () => {
  assert.equal(randomSeed(() => 0), 1);
  assert.ok(randomSeed(() => 0.999999999999) <= 0xffffffff);
  for (let i = 0; i < 1000; i++) {
    const s = randomSeed();
    assert.ok(Number.isInteger(s) && s >= 1 && s <= 0xffffffff);
  }
});

test('hit-stop holds for makes only, threes longest', () => {
  assert.equal(hitStopFor({ type: 'make', points: 2 }), FEEL.hitStop.score);
  assert.equal(hitStopFor({ type: 'make', points: 3 }), FEEL.hitStop.three);
  assert.ok(FEEL.hitStop.three > FEEL.hitStop.score);
  assert.equal(hitStopFor({ type: 'miss' }), 0);
  assert.equal(hitStopFor({ type: 'steal' }), 0);
  assert.equal(hitStopFor(null), 0);
});

console.log(`\n${passed} passed`);
