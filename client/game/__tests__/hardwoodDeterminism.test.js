/**
 * Autochess fight determinism, through the real public/engine.wasm.
 *   node client/game/__tests__/hardwoodDeterminism.test.js
 *
 * A fight must be a pure function of (engine build, seed, boards): that is
 * what lets a server re-run a reported round, and what a ghost replay needs.
 * This drives the engine the way the game does (App.vue syncEngineForRound,
 * then CourtCanvas's fixed stepper + referee) and checks:
 *   - the same seed and boards give the same final state, tick and score
 *   - frame pacing (60 Hz, 144 Hz, jittery frames, hit-stop holds) doesn't
 *     change the result: the horn is a tick count, not the wall clock
 *   - different seeds give different games
 *   - one pinned golden fight, so an engine change that alters outcomes is
 *     noticed and re-pinned on purpose (update GOLDEN with a note in the PR)
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createFixedStepper } from '../interpolate.js';
import { createReferee, SUBSTEP } from '../roundRef.js';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = join(here, '..', '..', '..', 'public');

const factory = new Function('require', '__dirname', `${readFileSync(join(publicDir, 'engine.js'), 'utf8')}; return Module;`)(
  createRequire(import.meta.url),
  publicDir,
);
// The engine logs every spawn; keep the test output readable.
const log = console.log;
console.log = () => {};
const wasm = await factory({ locateFile: (file) => join(publicDir, file) });
console.log = log;

let passed = 0;
const test = (name, fn) => {
  const quiet = console.log;
  console.log = () => {};
  try { fn(); } finally { console.log = quiet; }
  passed++;
  console.log(`  ok - ${name}`);
};

const HOME = [
  { name: 'Home Guard', speed: 80, shooting: 85, defense: 50, x: 0, y: 3 },
  { name: 'Home Wing', speed: 70, shooting: 75, defense: 60, x: 4, y: 3 },
  { name: 'Home Forward', speed: 60, shooting: 60, defense: 70, x: 1, y: 2 },
  { name: 'Home Big', speed: 45, shooting: 50, defense: 85, x: 3, y: 2 },
  { name: 'Home Point', speed: 75, shooting: 70, defense: 55, x: 2, y: 1 },
];
const AWAY = [
  { name: 'Ghost A', stats: { speed: 72, shooting: 72, defense: 62 }, x: 2, y: 1 },
  { name: 'Ghost B', stats: { speed: 66, shooting: 68, defense: 66 }, x: 1, y: 2 },
  { name: 'Ghost C', stats: { speed: 60, shooting: 64, defense: 72 }, x: 3, y: 2 },
  { name: 'Ghost D', stats: { speed: 70, shooting: 78, defense: 52 }, x: 1, y: 3 },
  { name: 'Ghost E', stats: { speed: 55, shooting: 58, defense: 80 }, x: 3, y: 3 },
];

function setUp(seed) {
  const gm = new wasm.GameManager();
  HOME.forEach((u, i) => {
    gm.SpawnUnit(i + 1, u.name, '', u.speed, u.shooting, u.defense);
    gm.SetPlayerCoordinates(i + 1, u.x, u.y, u.x, u.y);
  });
  gm.SetAwayTeamJSON(JSON.stringify({ units: AWAY.map((u, i) => ({ id: 100 + i, ...u })) }));
  gm.SetSeed(seed);
  gm.StartRound();
  return gm;
}

// The reference: one tick at a time until the referee calls it.
function straight(seed) {
  const gm = setUp(seed);
  const ref = createReferee();
  let s;
  do {
    gm.TickSimulation(SUBSTEP);
    s = JSON.parse(gm.GetGameStateJSON());
  } while (ref.afterTick(s.homeScore, s.awayScore) !== 'final');
  const json = gm.GetGameStateJSON();
  gm.delete();
  return { tick: ref.tick, home: s.homeScore, away: s.awayScore, json };
}

// The game's path: CourtCanvas's stepper, fed wall-clock frames.
function framed(seed, frameDts, simSpeed = 2.5) {
  const gm = setUp(seed);
  const ref = createReferee();
  let latest = null;
  const stepper = createFixedStepper({
    substep: SUBSTEP,
    maxSteps: 8,
    tick: (dt) => {
      if (ref.final) return;
      gm.TickSimulation(dt);
      latest = JSON.parse(gm.GetGameStateJSON());
      ref.afterTick(latest.homeScore, latest.awayScore);
    },
    read: () => latest ?? JSON.parse(gm.GetGameStateJSON()),
  });
  stepper.reset(JSON.parse(gm.GetGameStateJSON()));
  for (let f = 0; !ref.final; f++) {
    stepper.advance(frameDts(f) * simSpeed);
    assert.ok(f < 1e6, 'the referee never called the horn');
  }
  const json = gm.GetGameStateJSON();
  gm.delete();
  return { tick: ref.tick, home: latest.homeScore, away: latest.awayScore, json };
}

// A fixed pseudo-random frame-time sequence (no Math.random in tests)
const jitter = (f) => [1 / 60, 1 / 30, 1 / 144, 0.05, 0, 1 / 90, 0.021][(f * 7 + 3) % 7];
// A hit-stop holds the sim for a few frames out of every 40
const withHolds = (f) => (f % 40 < 6 ? 0 : 1 / 60);

// Pinned for shared-core game/seed-and-spot-roles. Re-pin on purpose when an
// engine change is meant to change outcomes.
const GOLDEN_SEED = 20261218;
const GOLDEN = { tick: 3000, home: 6, away: 8 };

test('the same seed and boards replay the same game', () => {
  const a = straight(4242);
  const b = straight(4242);
  assert.equal(a.json, b.json);
  assert.equal(a.tick, b.tick);
});

test('frame pacing never changes the result: 60 Hz, 144 Hz, jitter, hit-stop holds', () => {
  for (const seed of [1, 77, 4242]) {
    const ref = straight(seed);
    for (const [label, frames] of [
      ['60 Hz', () => 1 / 60],
      ['144 Hz', () => 1 / 144],
      ['jitter', jitter],
      ['hit-stop holds', withHolds],
    ]) {
      const got = framed(seed, frames);
      assert.equal(got.tick, ref.tick, `seed ${seed} ${label}: ended on tick ${got.tick}, not ${ref.tick}`);
      assert.equal(got.json, ref.json, `seed ${seed} ${label}: final state differs`);
    }
  }
});

test('different seeds give different games', () => {
  const finals = new Set([1, 2, 3, 4, 5, 6].map((s) => straight(s).json));
  assert.ok(finals.size >= 5, `only ${finals.size} distinct games from 6 seeds`);
});

test('golden fight', () => {
  const g = straight(GOLDEN_SEED);
  assert.deepEqual({ tick: g.tick, home: g.home, away: g.away }, GOLDEN,
    `golden fight is now ${JSON.stringify({ tick: g.tick, home: g.home, away: g.away })}`);
});

console.log(`\n${passed} passed`);
