/**
 * fightSetup: the one place a round's fight is built (the game and the
 * server's re-run both use it). Plain Node, real public/engine.wasm.
 *   node client/game/__tests__/fightSetup.test.js
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildFight, loadFight, playFight, normalizeGhostUnits, ghostSchemes, STAT_CAP } from '../fightSetup.js';
import { roundMatchups } from '../tactics.js';
import { rulesVersion, rulesVersionOf, RULE_FILES } from '../../../scripts/rulesVersion.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const publicDir = join(root, 'public');
const factory = new Function('require', '__dirname', `${readFileSync(join(publicDir, 'engine.js'), 'utf8')}; return Module;`)(
  createRequire(import.meta.url),
  publicDir,
);
const quiet = (fn) => { const l = console.log; console.log = () => {}; try { return fn(); } finally { console.log = l; } };
const wasm = await quiet(() => factory({ locateFile: (file) => join(publicDir, file) }));

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`  ok - ${name}`); };

const roster = [
  { id: 1, name: 'Shooter', team: 'GSW', stats: { shooting: 90, speed: 70, defense: 40 } },
  { id: 2, name: 'Hero', team: 'LAL', role: 'bench_hero', ppg_mean: 12, ppg_stddev: 4, stats: { shooting: 60, speed: 60, defense: 50 } },
  { id: 3, name: 'Big', team: 'MIN', stats: { shooting: 45, speed: 40, defense: 88 } },
];
const homeUnits = [
  { rosterId: 1, name: 'Shooter', team: 'GSW', courtX: 0, courtY: 3, stats: { shooting: 90, speed: 70, defense: 40 } },
  { rosterId: 2, name: 'Hero', team: 'LAL', courtX: 2, courtY: 1, stats: { shooting: 60, speed: 60, defense: 50 } },
  { rosterId: 3, name: 'Big', team: 'MIN', courtX: 2, courtY: 4, stats: { shooting: 45, speed: 40, defense: 88 } },
];
// A board as the server stores and serves it (string ids, x/y)
const opponentBoard = {
  team_name: 'Ghosts', offense: 'spread_pnr', coverage: 'drop',
  units: [
    { id: 'unit_1', rosterId: 3, name: 'Big', team: 'MIN', x: 2, y: 4, stats: { shooting: 45, speed: 40, defense: 88 } },
    { id: 'unit_2', rosterId: 2, name: 'Hero', team: 'LAL', x: 1, y: 2, stats: { shooting: 60, speed: 60, defense: 50 } },
    { id: 'unit_3', rosterId: 1, name: 'Shooter', team: 'GSW', x: 4, y: 3, stats: { shooting: 90, speed: 70, defense: 40 } },
  ],
};
const spec = { homeUnits, opponentBoard, myOffense: 'zoom', myCoverage: 'switch', roster, seed: 99 };

test('multipliers are the tactics matchup, both ways', () => {
  const f = buildFight(spec);
  const away = normalizeGhostUnits(opponentBoard);
  const ref = roundMatchups({
    myOffense: 'zoom', myCoverage: 'switch', theirOffense: 'spread_pnr', theirCoverage: 'drop',
    myUnits: homeUnits, theirUnits: away,
  });
  assert.deepEqual(f.matchups, ref);
  assert.deepEqual(f.ghost, { offense: 'spread_pnr', coverage: 'drop' });
});

test('shooting is scaled by the multiplier and capped; other stats are not', () => {
  const f = buildFight(spec);
  const hm = f.matchups.home.offenseMultiplier;
  const am = f.matchups.away.offenseMultiplier;
  f.home.forEach((u, i) => {
    assert.equal(u.shooting, Math.min(STAT_CAP, Math.round(homeUnits[i].stats.shooting * hm)));
    assert.equal(u.speed, homeUnits[i].stats.speed);
  });
  f.away.forEach((u, i) => {
    assert.equal(u.stats.shooting, Math.min(STAT_CAP, Math.round(opponentBoard.units[i].stats.shooting * am)));
  });
});

test('engine ids are lineup slots; ghost string ids become 900+', () => {
  const f = buildFight(spec);
  assert.deepEqual(f.home.map((u) => u.eid), [1, 2, 3]);
  assert.deepEqual(f.away.map((u) => u.id), [900, 901, 902]);
});

test('bench heroes come from the roster, on both teams', () => {
  const f = buildFight(spec);
  assert.deepEqual(f.home[1].hero, { ppgMean: 12, ppgStddev: 4 });
  assert.equal(f.home[0].hero, null);
  assert.equal(f.away[1].role, 'bench_hero');
  assert.equal(buildFight({ ...spec, roster: [] }).home[1].hero, null);
});

test('a ghost without schemes gets a deterministic pick', () => {
  const bare = { units: opponentBoard.units };
  const units = normalizeGhostUnits(bare);
  assert.deepEqual(ghostSchemes(bare, units), ghostSchemes(bare, units));
});

const play = (s) => quiet(() => {
  const gm = new wasm.GameManager();
  loadFight(gm, buildFight(s));
  const r = playFight(gm);
  gm.delete();
  return r;
});

test('a built fight replays exactly through the engine', () => {
  const a = play(spec);
  const b = play(spec);
  assert.deepEqual(a, b);
  assert.ok(a.ticks >= 3000);
  assert.equal(a.result, a.homeScore > a.awayScore ? 'win' : 'loss');
});

test('a reused engine plays every fight exactly like a fresh one', () => {
  // Nothing from an earlier fight may reach the next. App.vue still builds a
  // new GameManager per fight, as a second guard. Compares the full state on
  // every tick, so a drift that leaves the score alone also fails.
  const trace = (gm, s) => {
    loadFight(gm, buildFight(s));
    const states = [];
    const r = playFight({
      TickSimulation: (dt) => gm.TickSimulation(dt),
      GetGameStateJSON: () => { const j = gm.GetGameStateJSON(); states.push(j); return j; },
    });
    return { ...r, states: states.join('\n') };
  };
  quiet(() => {
    const reused = new wasm.GameManager();
    for (let seed = 1; seed <= 12; seed++) {
      // Lineups of 3, 2 and 1, so a smaller one follows a bigger one too
      const s = { ...spec, seed, homeUnits: homeUnits.slice(0, 3 - (seed % 3)) };
      const gm = new wasm.GameManager();
      const fresh = trace(gm, s);
      gm.delete();
      for (const id of [1, 2, 3]) reused.RemovePlayer(id);   // loadFight wants an empty roster
      const again = trace(reused, s);
      assert.equal(again.homeScore, fresh.homeScore, `seed ${seed}: home score`);
      assert.equal(again.awayScore, fresh.awayScore, `seed ${seed}: away score`);
      assert.ok(again.states === fresh.states, `seed ${seed}: a tick differs on the reused engine`);
    }
    reused.delete();
  });
});

test('the seed and the coverage call both change the fight', () => {
  const base = play(spec);
  const seeds = new Set([1, 2, 3, 4, 5].map((seed) => JSON.stringify(play({ ...spec, seed }))));
  assert.ok(seeds.size >= 3, `only ${seeds.size} distinct results from 5 seeds`);
  const covs = new Set(['drop', 'switch', 'blitz', 'ice', 'zone23']
    .map((myCoverage) => JSON.stringify(buildFight({ ...spec, myCoverage }).away.map((u) => u.stats.shooting))));
  assert.ok(covs.size >= 2, 'coverage changes the ghost shooting');
  assert.ok(base);
});

test('rules version: stable, and it covers every rule file', () => {
  assert.match(rulesVersion(root), /^hw1-[0-9a-f]{16}$/);
  assert.equal(rulesVersion(root), rulesVersion(root));
  for (const [name] of RULE_FILES) {
    const v = rulesVersionOf((n) => readFileSync(join(root, Object.fromEntries(RULE_FILES)[n])));
    const touched = rulesVersionOf((n) => {
      const b = readFileSync(join(root, Object.fromEntries(RULE_FILES)[n]));
      return n === name ? Buffer.concat([b, Buffer.from(' ')]) : b;
    });
    assert.notEqual(v, touched, `changing ${name} changes the version`);
  }
});

console.log(`\n${passed} passed`);
