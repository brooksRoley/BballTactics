// WASM engine mechanics smoke test.
// Standalone: `node client/game/__tests__/engine.smoke.test.js` — no dependencies.
//
// With the JS-fallback sim removed, the WASM engine is the ONLY simulation.
// This test drives the real public/engine.wasm the way App.vue does each
// round: spawn home units, load a ghost away team, start the round, tick,
// and assert the mechanics actually run (state exports, both rosters present,
// movement happens, somebody scores).

import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { detectEvents } from '../events.js';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..', '..');
const publicDir = join(repoRoot, 'public');

// engine.js is a classic-script Emscripten factory (`var Module = ...`), not
// an ES module — evaluate it and hand back the factory. Its Node branch calls
// require() and __dirname, which don't exist in ESM scope, so pass them in.
const factory = new Function('require', '__dirname', `${readFileSync(join(publicDir, 'engine.js'), 'utf8')}; return Module;`)(
  createRequire(import.meta.url),
  publicDir,
);
const wasm = await factory({
  locateFile: (file) => join(publicDir, file),
});

let passed = 0;
let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok    ${name}`);
    passed++;
  } catch (e) {
    console.log(`  FAIL  ${name}\n        ${e.message}`);
    failed++;
  }
}

console.log('engine.smoke.test.js');

const eng = new wasm.GameManager();

test('new bindings exist (SpawnUnit, SetAwayTeamJSON, SetBenchHero)', () => {
  assert.strictEqual(typeof eng.SpawnUnit, 'function');
  assert.strictEqual(typeof eng.SetAwayTeamJSON, 'function');
  assert.strictEqual(typeof eng.SetBenchHero, 'function');
});

// Mirror App.vue's syncEngineForRound: home units with tactics-scaled shooting.
// Coordinates are planning-grid cells (0-4), as PlanningPhase emits them.
eng.SpawnUnit(1, 'Steph Curry', 'GSW', 63, 74, 51);
eng.SetPlayerCoordinates(1, 2, 1, 2, 1);
eng.SpawnUnit(2, 'Rudy Gobert', 'MIN', 35, 47, 72);
eng.SetPlayerCoordinates(2, 1, 3, 1, 3);
eng.SetAwayTeamJSON(JSON.stringify({
  units: [
    { id: 901, name: 'Ghost Guard', x: 2, y: 1, stats: { shooting: 60, speed: 55, defense: 45 } },
    { id: 902, name: 'Ghost Big', x: 1, y: 3, stats: { shooting: 45, speed: 35, defense: 65 } },
  ],
}));
// Seeded: unseeded, about 4% of these 2-on-2 fights go scoreless for 40 s
// (measured over 500 seeds), which made this test flaky in CI.
eng.SetSeed(1);
eng.StartRound();

let state = JSON.parse(eng.GetGameStateJSON());

test('state JSON exports players, bots, ball, and numeric scores', () => {
  assert.ok(Array.isArray(state.players) && state.players.length === 2, `players: ${state.players?.length}`);
  assert.ok(Array.isArray(state.bots) && state.bots.length === 2, `bots: ${state.bots?.length}`);
  assert.ok(state.ball && typeof state.ball.x === 'number');
  assert.strictEqual(typeof state.homeScore, 'number');
  assert.strictEqual(typeof state.awayScore, 'number');
});

test('ghost board became the away team (names survive the round trip)', () => {
  const botNames = state.bots.map(b => b.name).sort();
  assert.deepStrictEqual(botNames, ['Ghost Big', 'Ghost Guard']);
});

const before = state.players.map(p => ({ x: p.x, y: p.y }));

// Tick 40 simulated seconds at 60fps steps — the in-game round is 10s, so this
// is 4 rounds' worth of basketball; someone must score.
for (let i = 0; i < 40 * 60; i++) eng.TickSimulation(1 / 60);
state = JSON.parse(eng.GetGameStateJSON());

test('players actually move under simulation', () => {
  const moved = state.players.some((p, i) =>
    Math.abs(p.x - before[i].x) > 1 || Math.abs(p.y - before[i].y) > 1);
  assert.ok(moved, 'no player moved after 40s of ticks');
});

test('scoring mechanics fire within 40 simulated seconds', () => {
  const total = state.homeScore + state.awayScore;
  assert.ok(total > 0, `homeScore=${state.homeScore} awayScore=${state.awayScore}`);
  console.log(`        (final: ${state.homeScore} - ${state.awayScore})`);
});

test('RemovePlayer + respawn rebuilds a clean round (per-round reset path)', () => {
  eng.RemovePlayer(1);
  eng.RemovePlayer(2);
  eng.SpawnUnit(3, 'Fresh Legs', 'LAL', 50, 50, 50);
  eng.SetPlayerCoordinates(3, 2, 2, 2, 2);
  eng.StartRound();
  const s = JSON.parse(eng.GetGameStateJSON());
  assert.strictEqual(s.players.length, 1);
  assert.strictEqual(s.players[0].name, 'Fresh Legs');
});

// Ball flight: shots and passes travel instead of teleporting. Points land
// when a shot flight reaches the rim, so the score, the ball and the rim
// effects arrive together, and events.js reads it frame by frame.
test('shots and passes fly; points land on arrival; events match the score', () => {
  const gm = new wasm.GameManager();
  const five = [[63, 74, 51], [70, 70, 60], [55, 65, 70], [60, 60, 55], [50, 72, 45]];
  five.forEach(([spd, sht, def], i) => {
    gm.SpawnUnit(i + 1, `Home ${i}`, '', spd, sht, def);
    gm.SetPlayerCoordinates(i + 1, (i % 3) + 1, (i % 4) + 1, (i % 3) + 1, (i % 4) + 1);
  });
  gm.SetAwayTeamJSON(JSON.stringify({
    units: five.map(([spd, sht, def], i) => ({ id: 100 + i, name: `Away ${i}`, x: (i % 3) + 1, y: (i % 4) + 1, stats: { speed: spd, shooting: sht, defense: def } })),
  }));
  gm.SetSeed(7);
  gm.StartRound();
  let prev = JSON.parse(gm.GetGameStateJSON());
  const seen = new Set();
  let makePts = 0, misses = 0, shotsEnded = 0, scoredOffFlight = 0, scoreChanges = 0;
  for (let t = 0; t < 60 * 60; t++) {
    gm.TickSimulation(1 / 60);
    const next = JSON.parse(gm.GetGameStateJSON());
    seen.add(next.ball.flight);
    const scored = next.homeScore + next.awayScore > prev.homeScore + prev.awayScore;
    if (scored) { scoreChanges++; if (prev.ball.flight === 'shot') scoredOffFlight++; }
    if (prev.ball.flight === 'shot' && next.ball.flight !== 'shot') shotsEnded++;
    for (const e of detectEvents(prev, next)) {
      if (e.type === 'make') makePts += e.points;
      if (e.type === 'miss') misses++;
    }
    prev = next;
  }
  gm.delete();
  assert.ok(seen.has('shot') && seen.has('pass'), `flights seen: ${[...seen]}`);
  assert.ok(scoreChanges > 0, 'nobody scored in 60 s');
  assert.strictEqual(scoredOffFlight, scoreChanges, 'a basket landed without a shot in flight');
  assert.strictEqual(makePts, prev.homeScore + prev.awayScore);
  assert.strictEqual(misses, shotsEnded - scoreChanges, 'every shot that ends without points is one miss');
  console.log(`        (${shotsEnded} shots, ${scoreChanges} made, ${misses} missed; final ${prev.homeScore}-${prev.awayScore})`);
});

console.log(`\n${passed} passed, ${failed} failed (${passed + failed} total)`);
process.exit(failed > 0 ? 1 : 0);
