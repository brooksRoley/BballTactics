// Balance sweep: run many fights through the real WASM engine in Node and
// report win rates, scoring, and two motion measures.
//
//   node scripts/balance-sweep.mjs [engineDir=public] [sims=300] [regSecs] [otSecs]
//
// A fight is set up the way App.vue's syncEngineForRound does it (SpawnUnit for
// home, SetAwayTeamJSON for the ghost board, StartRound) and ticked the way
// CourtCanvas does it: fixed 1/60 s steps through regulation, then
// sudden-death overtime; a tie after OT is a home loss. Regulation and OT
// default to the game's clock (client/game/roundClock.js, in sim seconds);
// pass regSecs / otSecs to try another round length before changing it.
//
// Matchups:
//   top vs bottom   the five most expensive players vs the five cheapest:
//                   does talent decide games? (build review: 86%)
//   random mirror   the same random five on both sides: what does the home
//                   side get for free? (build review: 56%, ties count as losses)
//
// Motion measures, per sim second:
//   bunching        pairs of players closer than BUNCH_PX, averaged over ticks
//   teleports       ticks where the ball moved more than TELEPORT_PX
//   shots / passes  flights started per game (engines that report ball.flight)
//
// Pass an engine directory to compare builds: `node scripts/balance-sweep.mjs
// /tmp/old-engine` vs the default `public/`.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { REGULATION_SIM_SECONDS, OT_SIM_SECONDS } from '../client/game/roundClock.js';
import { createReferee } from '../client/game/roundRef.js';

const engineDir = resolve(process.argv[2] ?? 'public');
const SIMS = Number(process.argv[3] ?? 300);
const DT = 1 / 60;
const REG_SECS = Number(process.argv[4] ?? REGULATION_SIM_SECONDS);
const OT_SECS = Number(process.argv[5] ?? OT_SIM_SECONDS);
const REGULATION_TICKS = Math.round(REG_SECS * 60);
const OT_TICKS = Math.round(OT_SECS * 60);
const BUNCH_PX = 20;
const TELEPORT_PX = 30;

const factory = new Function('require', '__dirname', `${readFileSync(join(engineDir, 'engine.js'), 'utf8')}; return Module;`)(
  createRequire(import.meta.url),
  engineDir,
);
const wasm = await factory({ locateFile: (file) => join(engineDir, file) });
const roster = JSON.parse(readFileSync(resolve('public/engine_roster.json'), 'utf8')).filter((p) => p.is_active !== false);

// A spread opening on the planning grid (cells 0–4), the same for both sides.
const FORMATION = [[2, 1], [1, 2], [3, 2], [1, 3], [3, 3]];
// Cells that land on the engine's floor spots (GameManager::PlanningToCourt,
// then Court::AssignSpots): slots 0 and 1 are the corners, 2 and 3 the wings,
// 4 the top of the key.
const SPOTS = [[0, 3], [4, 3], [1, 2], [3, 2], [2, 1]];

// Seeded so a sweep is repeatable: every fight and every random five comes
// from SEED (argv[6], default 1). Engines without SetSeed play unseeded.
const SEED = Number(process.argv[6] ?? 1) >>> 0;
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const nextSeed = () => (Math.floor(rand() * 0xfffffffe) >>> 0) + 1;

function fight(home, away, { homeCells = FORMATION, awayCells = FORMATION, seed = nextSeed() } = {}) {
  const gm = new wasm.GameManager();
  home.forEach((p, i) => {
    gm.SpawnUnit(i + 1, p.name, p.team || '', p.stats.speed, p.stats.shooting, p.stats.defense);
    const [x, y] = homeCells[i];
    gm.SetPlayerCoordinates(i + 1, x, y, x, y);
  });
  gm.SetAwayTeamJSON(JSON.stringify({
    units: away.map((p, i) => ({ id: 100 + i, name: p.name, x: awayCells[i][0], y: awayCells[i][1], stats: p.stats })),
  }));
  if (typeof gm.SetSeed === 'function') gm.SetSeed(seed);
  gm.StartRound();
  const referee = createReferee({ regulationTicks: REGULATION_TICKS, overtimeTicks: OT_TICKS });
  let threes = 0;

  let bunchSum = 0;
  let teleports = 0;
  let ticks = 0;
  let shots = 0;
  let passes = 0;
  let prevFlight = 'none';
  let prevBall = null;
  let s = JSON.parse(gm.GetGameStateJSON());
  let prevTotal = 0;
  const step = () => {
    gm.TickSimulation(DT);
    s = JSON.parse(gm.GetGameStateJSON());
    ticks++;
    const all = [...(s.players || []), ...(s.bots || [])];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        if (Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y) < BUNCH_PX) bunchSum++;
      }
    }
    if (prevBall && Math.hypot(s.ball.x - prevBall.x, s.ball.y - prevBall.y) > TELEPORT_PX) teleports++;
    prevBall = { x: s.ball.x, y: s.ball.y };
    // Older engines don't report flights; there every shot turned the ball
    // loose (made shots reset it, misses arced off), so count held → loose.
    if (s.homeScore + s.awayScore - prevTotal === 3) threes++;
    prevTotal = s.homeScore + s.awayScore;
    const flight = s.ball.flight ?? (s.ball.isPossessed ? 'none' : 'loose');
    if (flight !== prevFlight && (flight === 'shot' || (flight === 'loose' && prevFlight === 'none'))) shots++;
    if (flight !== prevFlight && flight === 'pass') passes++;
    prevFlight = flight;
  };
  // The game's own referee (client/game/roundRef.js) calls the horn.
  do step(); while (referee.afterTick(s.homeScore, s.awayScore) !== 'final');
  gm.delete();
  const secs = ticks * DT;
  return { home: s.homeScore, away: s.awayScore, bunchPerSec: bunchSum / ticks, teleportsPerSec: teleports / secs, shots, passes, threes };
}

function sweep(label, pick) {
  const results = Array.from({ length: SIMS }, () => fight(...pick()));
  const n = results.length;
  const avg = (f) => results.reduce((a, r) => a + f(r), 0) / n;
  const row = {
    matchup: label,
    homeWin: `${((100 * results.filter((r) => r.home > r.away).length) / n).toFixed(0)}%`,
    avgScore: `${avg((r) => r.home).toFixed(1)}–${avg((r) => r.away).toFixed(1)}`,
    points: avg((r) => r.home + r.away).toFixed(1),
    scoreless: `${((100 * results.filter((r) => r.home + r.away === 0).length) / n).toFixed(0)}%`,
    bunching: avg((r) => r.bunchPerSec).toFixed(2),
    teleportsPerSec: avg((r) => r.teleportsPerSec).toFixed(3),
    shots: avg((r) => r.shots).toFixed(1),
    passes: avg((r) => r.passes).toFixed(1),
    threes: avg((r) => r.threes).toFixed(1),
  };
  return row;
}

const byCost = [...roster].sort((a, b) => b.cost - a.cost || b.stats.shooting - a.stats.shooting);
const top = byCost.slice(0, 5);
const bottom = byCost.slice(-5);
const randomFive = () => {
  const pool = [...roster];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 5);
};

// Placement: the same random five on both sides. Home stands its two best
// shooters in the corners, away its two worst. Does where you put players
// change who wins? 50% means placement is decoration.
const placement = () => {
  const five = randomFive();
  const byShooting = [...five].sort((a, b) => b.stats.shooting - a.stats.shooting);
  const good = [byShooting[0], byShooting[1], byShooting[2], byShooting[3], byShooting[4]];
  const bad = [byShooting[4], byShooting[3], byShooting[2], byShooting[1], byShooting[0]];
  return [good, bad, { homeCells: SPOTS, awayCells: SPOTS }];
};

// Corner vs wing: both sides play their two best shooters away from the top,
// home in the corners, away on the wings. Isolates the corner spot itself.
const cornerVsWing = () => {
  const five = randomFive();
  const s = [...five].sort((a, b) => b.stats.shooting - a.stats.shooting);
  return [[s[0], s[1], s[2], s[3], s[4]], [s[2], s[3], s[0], s[1], s[4]], { homeCells: SPOTS, awayCells: SPOTS }];
};

console.log(`engine: ${engineDir} · ${SIMS} sims per matchup · ${REG_SECS} s regulation + ${OT_SECS} s OT (sim time) · seed ${SEED}`);
console.table([
  sweep('top vs bottom', () => [top, bottom]),
  sweep('random mirror', () => { const five = randomFive(); return [five, five]; }),
  sweep('shooters in corners', placement),
  sweep('corner vs wing shooters', cornerVsWing),
]);
