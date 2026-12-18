// Fight setup for an Autochess round: everything that decides a fight, built
// as plain data and fed to the engine the same way everywhere.
//
// Used by App.vue (the game) and, as a byte-for-byte vendored copy, by the
// zero-next server, which re-runs a reported round to check its result. One
// module means the two can't drift. The server only trusts a re-run when its
// copy of these rules hashes the same as the client's (see rulesVersion.js).
//
// No Vue, no DOM, no Math.random: the same inputs give the same fight.
import { roundMatchups, schemes } from './tactics.js';
import { createReferee, verdict, SUBSTEP } from './roundRef.js';

export const STAT_CAP = 99; // mirrors PlayerEntity::ClampStats in shared-core

/** Ghost board units in the shape the game uses (ids, grid spots, stats). */
export function normalizeGhostUnits(board) {
  const units = Array.isArray(board?.units) ? board.units : [];
  return units.map((u, i) => ({
    id: typeof u.id === 'number' ? u.id : 900 + i,
    rosterId: u.rosterId ?? null,
    name: u.name || `Ghost ${i + 1}`,
    cost: u.cost ?? 1,
    star: u.star ?? 1,
    courtX: u.courtX ?? u.x ?? 2,
    courtY: u.courtY ?? u.y ?? 2,
    stats: {
      shooting: u.stats?.shooting ?? 45,
      speed: u.stats?.speed ?? 45,
      defense: u.stats?.defense ?? 45,
    },
  }));
}

/** The ghost's schemes: the ones it filed, or a deterministic pick for boards that predate them. */
export function ghostSchemes(board, units) {
  if (board?.offense && board?.coverage) {
    const validOff = schemes.offenses.some((o) => o.id === board.offense);
    const validCov = schemes.coverages.some((c) => c.id === board.coverage);
    if (validOff && validCov) return { offense: board.offense, coverage: board.coverage };
  }
  let ghostId = 0;
  for (const u of units) {
    ghostId += typeof u.id === 'number'
      ? u.id
      : String(u.name || '').split('').reduce((s, ch) => s + ch.charCodeAt(0), 0);
  }
  return {
    offense: schemes.offenses[ghostId % schemes.offenses.length].id,
    coverage: schemes.coverages[ghostId % schemes.coverages.length].id,
  };
}

/** Bench-hero tags live only in the roster; both teams look them up by rosterId. */
export function benchHeroIn(roster, rosterId) {
  const p = (roster || []).find((r) => r.id === rosterId);
  return p && p.role === 'bench_hero' ? p : null;
}

const scaled = (shooting, mult) => Math.min(STAT_CAP, Math.round(shooting * mult));

/**
 * Build one round's fight as plain data.
 *
 * @param {object} p
 * @param {Array}  p.homeUnits     my on-court units, in lineup order: { name, team, rosterId, courtX, courtY, stats }
 * @param {object} p.opponentBoard the ghost board as served ({ units, offense?, coverage? })
 * @param {string} p.myOffense     offense id
 * @param {string} p.myCoverage    coverage id (the scouting-report call)
 * @param {Array}  p.roster        roster entries (for bench-hero tags)
 * @param {number} p.seed          the fight's RNG seed
 */
export function buildFight({ homeUnits, opponentBoard, myOffense, myCoverage, roster = [], seed }) {
  const awayUnits = normalizeGhostUnits(opponentBoard);
  const ghost = ghostSchemes(opponentBoard, awayUnits);
  const matchups = roundMatchups({
    myOffense, myCoverage,
    theirOffense: ghost.offense, theirCoverage: ghost.coverage,
    myUnits: homeUnits, theirUnits: awayUnits,
  });
  const homeMult = matchups.home.offenseMultiplier;
  const awayMult = matchups.away.offenseMultiplier;

  // Engine ids are lineup slots, not roster ids: two unmerged copies of the
  // same player share a roster id and would overwrite each other in-engine.
  const home = homeUnits.map((u, slot) => {
    const hero = benchHeroIn(roster, u.rosterId);
    return {
      eid: slot + 1,
      name: u.name,
      team: u.team || '',
      speed: u.stats.speed,
      shooting: scaled(u.stats.shooting, homeMult),
      defense: u.stats.defense,
      x: u.courtX,
      y: u.courtY,
      hero: hero ? { ppgMean: hero.ppg_mean ?? 0, ppgStddev: hero.ppg_stddev ?? 0 } : null,
    };
  });
  const away = awayUnits.map((g) => {
    const hero = benchHeroIn(roster, g.rosterId);
    return {
      id: g.id,
      name: g.name,
      x: g.courtX,
      y: g.courtY,
      stats: { ...g.stats, shooting: scaled(g.stats.shooting, awayMult) },
      ...(hero ? { role: 'bench_hero', ppg_mean: hero.ppg_mean, ppg_stddev: hero.ppg_stddev } : {}),
    };
  });

  return { seed, home, away, awayUnits, ghost, matchups };
}

/** Put a built fight into a GameManager with no players on it, seeded and started. */
export function loadFight(gm, fight) {
  for (const u of fight.home) {
    gm.SpawnUnit(u.eid, u.name, u.team, u.speed, u.shooting, u.defense);
    gm.SetPlayerCoordinates(u.eid, u.x, u.y, u.x, u.y);
    if (u.hero) gm.SetBenchHero(u.eid, u.hero.ppgMean, u.hero.ppgStddev);
  }
  gm.SetAwayTeamJSON(JSON.stringify({ units: fight.away }));
  // Seed before StartRound (the jump ball is the first draw).
  gm.SetSeed(fight.seed);
  gm.StartRound();
}

/**
 * Play a loaded fight to the horn, headless, with the game's referee.
 * @returns {{ result: 'win'|'loss', homeScore: number, awayScore: number, overtime: boolean, ticks: number }}
 */
export function playFight(gm, refereeOpts) {
  const referee = createReferee(refereeOpts);
  let s;
  do {
    gm.TickSimulation(SUBSTEP);
    s = JSON.parse(gm.GetGameStateJSON());
  } while (referee.afterTick(s.homeScore, s.awayScore) !== 'final');
  return {
    result: verdict(s.homeScore, s.awayScore),
    homeScore: s.homeScore,
    awayScore: s.awayScore,
    overtime: referee.overtime,
    ticks: referee.tick,
  };
}
