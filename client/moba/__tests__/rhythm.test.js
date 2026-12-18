/** node client/moba/__tests__/rhythm.test.js */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RHYTHM, startRhythm, onRhythmEvent, levelOf, onTwos } from '../rhythm.js';
import { createMatch } from '../match.js';
import { snapTime, bouncePhase, SIXTEENTH, SNAP } from '../../audio/courtBeat.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`  ok  ${name}`); };
const you = { id: 1, team: 'home', hasBall: true };
const run = (events, s = startRhythm(), who = you) => events.reduce((r, e) => onRhythmEvent(r.state, e, who), { state: s, cue: null });
const cast = (slot) => ({ type: 'cast', slot, playerId: 1, team: 'home' });
const make = (points, playerId = 1, team = 'home') => ({ type: 'make', points, playerId, team });

test('moves ride until you score, then bank', () => {
  const mid = run([cast('Q'), cast('W')]);
  assert.equal(mid.state.riding, 8 + 9);
  assert.equal(mid.state.meter, 0);
  const { state, cue } = onRhythmEvent(mid.state, make(2), you);
  assert.equal(cue.type, 'bank');
  assert.equal(state.meter, 17 + 12);
  assert.equal(state.riding, 0);
  assert.equal(state.best, 29);
});

test('mixing moves beats repeating one, and the pocket is capped', () => {
  assert.ok(run([cast('Q'), cast('W')]).state.riding > run([cast('W'), cast('W')]).state.riding);
  assert.equal(run(Array.from({ length: 20 }, (_, i) => cast('QR'[i % 2]))).state.riding, RHYTHM.maxRiding);
});

test('a miss drops the pocket; a strip costs meter too', () => {
  const hot = { ...startRhythm(), meter: 60, level: 1, riding: 20, links: 2 };
  assert.deepEqual([run([{ type: 'miss', playerId: 1, team: 'home' }], hot).state.meter, run([{ type: 'miss', playerId: 1, team: 'home' }], hot).state.riding], [60, 0]);
  const { state, cue } = run([{ type: 'steal', playerId: 9, victimId: 1, team: 'away' }], hot);
  assert.equal(state.meter, 60 - RHYTHM.stripped);
  assert.equal(cue.lost, 20);
});

test('off the ball a move does not count, and other players change nothing of yours', () => {
  assert.equal(run([cast('Q')], startRhythm(), { ...you, hasBall: false }).state.riding, 0);
  assert.equal(run([{ ...cast('Q'), playerId: 2 }, { type: 'miss', playerId: 2, team: 'home' }]).state.riding, 0);
  assert.equal(run([cast('Q'), make(2, 3)]).state.meter, 4, 'a teammate scoring banks half');
});

test('levels: cold, warm, cooking; the meter stays in 0..100', () => {
  assert.deepEqual([0, 34, 35, 79, 80, 100].map((m) => levelOf(m)), [0, 0, 1, 1, 2, 2]);
  assert.equal(run(Array(12).fill(make(3))).state.meter, 100);
  assert.equal(run(Array(12).fill(make(2, 9, 'away'))).state.meter, 0);
  assert.equal(run([make(3), make(3)]).cue.levelUp, true);
});

test('watching a real match changes nothing in it', () => {
  const roster = JSON.parse(readFileSync(new URL('../../../public/engine_roster.json', import.meta.url), 'utf8')).filter((p) => p.is_active !== false);
  const play = (watch) => {
    const m = createMatch({ roster, humanId: roster[0].id, seed: 7, quarterLength: 12 });
    let s = startRhythm();
    for (let i = 0; i < 60 * 70; i++) {
      if (i % 90 === 0) m.command({ type: 'cast', slot: 'QWER'[(i / 90) % 4], x: 600, y: 200 });
      if (i % 200 === 0) m.command({ type: 'shoot' });
      m.step(1 / 60);
      const h = m.view().hud.human;
      for (const e of m.drainEvents()) if (watch) s = onRhythmEvent(s, e, { id: h.id, team: 'home', hasBall: h.hasBall }).state;
    }
    const v = m.view();
    return { out: JSON.stringify([v.homeScore, v.awayScore, v.players, v.bots, v.ball]), s };
  };
  const a = play(true);
  assert.equal(a.out, play(false).out);
  assert.ok(a.s.banked > 0, 'the real event names reach the meter');
});

test('poses land on held frames', () => {
  assert.deepEqual([0, 0.1, 0.25, 0.3, 0.9, 1].map((t) => onTwos(t)), [0, 0.25, 0.25, 0.5, 1, 1]);
});

test('a sound waits for the beat only when it is close', () => {
  const step = SIXTEENTH / 2;
  assert.ok(Math.abs(snapTime(step - 0.02, 0) - step) < 1e-9);
  for (let t = 0; t < 2; t += 0.0037) {
    const wait = snapTime(t, 0) - t;
    assert.ok(wait >= 0 && wait <= SNAP + 1e-9);
  }
  assert.ok(bouncePhase(SIXTEENTH * 2 + 0.001, 0) < 0.01, 'the ball is on the floor on the eighth note');
});

console.log(`${passed} passed`);
