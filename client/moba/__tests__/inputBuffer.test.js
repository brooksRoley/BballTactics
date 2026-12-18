/** node client/moba/__tests__/inputBuffer.test.js */
import assert from 'node:assert/strict';
import { createMatch, replay, INPUT_BUFFER_TICKS } from '../match.js';
import { roster, byName } from './helpers.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

/** A teammate's pass on its way to you, `ticks` ticks from your hands; defenders parked far off. */
function incomingPass(ticks) {
  const mt = createMatch({ roster, humanId: byName('Jalen Brunson').id, seed: 3 });
  const m = mt._m;
  for (const d of m.teams.away) { d.pos = { x: 20, y: 20 + d.idx * 60 }; d.think = 99; }
  m.human.pos = { x: 640, y: 200 };
  const from = m.teams.home[1];
  const setUp = (px) => {
    from.pos = { x: 300, y: 200 };
    m.ball.state = 'pass'; m.ball.holder = null; m.ball.z = 10;
    m.ball.pos = { x: 640 - px, y: 200 };
    m.ball.pass = { fromId: from.id, toId: m.human.id, tried: new Set(m.teams.away.map((d) => d.id)) };
  };
  // Find the distance that takes exactly `ticks` by flying it once.
  for (let px = 10; px < 400; px += 2) {
    const probe = JSON.stringify(m.human.pos);
    setUp(px);
    let n = 0;
    while (m.ball.state === 'pass' && n < 60) { mt.runTicks(1); n++; }
    m.human.pos = JSON.parse(probe);
    if (n === ticks) { setUp(px); mt.drainEvents(); return { mt, m, from }; }
  }
  throw new Error('no such pass');
}
const types = (mt) => mt.drainEvents().map((e) => e.type);

test('a shot pressed just before the catch goes up on the catch', () => {
  const { mt } = incomingPass(4);
  mt.command({ type: 'shoot' });
  mt.runTicks(INPUT_BUFFER_TICKS + 1);
  const seen = types(mt);
  assert.ok(seen.includes('shot'));
  assert.ok(!seen.includes('denied'));
});

test('pressed too early, it is dropped and says why', () => {
  const { mt, m } = incomingPass(20);
  mt.command({ type: 'shoot' });
  mt.runTicks(30);
  const seen = types(mt);
  assert.ok(seen.includes('denied'));
  assert.ok(!seen.includes('shot'));
  assert.equal(m.buffer, null);
});

test('with nothing on its way, the answer is immediate', () => {
  const { mt, m, from } = incomingPass(20);
  m.ball.state = 'held'; m.ball.holder = from.id; m.ball.pass = null;
  mt.command({ type: 'shoot' });
  mt.runTicks(1);
  assert.ok(types(mt).includes('denied'));
});

test('a touch pass moves the ball on; clicking the passer does not give it back', () => {
  const { mt, m } = incomingPass(4);
  const mate = m.teams.home[2];
  mate.pos = { x: 500, y: 60 };
  mt.command({ type: 'click', ...mate.pos });
  mt.runTicks(6);
  assert.equal(m.ball.state, 'pass');
  assert.equal(m.ball.pass.toId, mate.id);

  const again = incomingPass(4);
  again.mt.command({ type: 'click', ...again.from.pos });
  again.mt.runTicks(6);
  assert.equal(again.m.ball.holder, again.m.human.id);
});

test('an ability pressed as its cooldown ends fires; the latest press wins', () => {
  const { mt, m } = incomingPass(4);
  m.human.cd.W = 0.05;
  mt.command({ type: 'cast', slot: 'W' });
  mt.runTicks(5);
  assert.ok(m.human.buffs.burstUntil > m.time);

  const b = incomingPass(4);
  b.mt.command({ type: 'shoot' });
  b.mt.command({ type: 'stop' });
  b.mt.runTicks(8);
  assert.ok(!types(b.mt).includes('shot'));
});

test('a match full of early presses replays to the same hash', () => {
  const mt = createMatch({ roster, humanId: byName('Steph Curry').id, seed: 11, quarterLength: 15, quarters: 2 });
  for (let i = 0; i < 60 * 60 && mt._m.phase !== 'final'; i++) {
    const b = mt._m.ball;
    if (b.state === 'pass' && i % 3 === 0) mt.command({ type: i % 2 ? 'shoot' : 'cast', slot: 'Q' });
    else if (i % 40 === 0) mt.command({ type: 'move', x: 650, y: 100 + (i % 200) });
    mt.runTicks(1);
  }
  assert.equal(replay({ roster, ...mt.record() }).hash, mt.hash());
});

console.log(`${passed} passed`);
