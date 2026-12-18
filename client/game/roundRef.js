// Round referee for an Autochess fight: decides, tick by tick, when the round
// is over. Shared by CourtCanvas.vue (the game) and scripts/balance-sweep.mjs
// (the balance sweep), so both end a round on the same tick.
//
// The horn is counted in sim ticks, never in wall-clock time. With a seeded
// engine a fight is then a pure function of (engine build, seed, boards): the
// same inputs reach the same final tick and the same score at any frame rate,
// on any machine, and a server can re-run the fight to check a reported result.
//
// Rule: REGULATION_TICKS of play. Tied at the horn, sudden-death overtime: the
// first tick on which the scores differ ends it, for up to OVERTIME_TICKS.
// Still tied after that counts as a home loss (see verdict()).
import { REGULATION_SIM_SECONDS, OT_SIM_SECONDS } from './roundClock.js';

export const SUBSTEP = 1 / 60;
export const REGULATION_TICKS = Math.round(REGULATION_SIM_SECONDS / SUBSTEP);
export const OVERTIME_TICKS = Math.round(OT_SIM_SECONDS / SUBSTEP);

/**
 * @param {{ regulationTicks?: number, overtimeTicks?: number }} [opts]
 */
export function createReferee({ regulationTicks = REGULATION_TICKS, overtimeTicks = OVERTIME_TICKS } = {}) {
  let tick = 0;
  let overtime = false;
  let final = false;

  return {
    /**
     * Report the scores after one sim tick.
     * @returns {'play'|'overtime'|'final'}
     */
    afterTick(homeScore, awayScore) {
      if (final) return 'final';
      tick++;
      if (overtime) {
        if (homeScore !== awayScore || tick >= regulationTicks + overtimeTicks) final = true;
      } else if (tick >= regulationTicks) {
        if (homeScore === awayScore && overtimeTicks > 0) overtime = true;
        else final = true;
      }
      return final ? 'final' : overtime ? 'overtime' : 'play';
    },

    /** Sim seconds left in the current period (regulation or overtime). */
    simSecondsLeft() {
      const end = overtime ? regulationTicks + overtimeTicks : regulationTicks;
      return Math.max(0, end - tick) * SUBSTEP;
    },

    get tick() { return tick; },
    get overtime() { return overtime; },
    get final() { return final; },
  };
}

/** A tie after overtime is a home loss. */
export function verdict(homeScore, awayScore) {
  return homeScore > awayScore ? 'win' : 'loss';
}

/** A fresh 32-bit, non-zero fight seed (0 means "unpredictable" to the engine). */
export function randomSeed(rand = Math.random) {
  return (Math.floor(rand() * 0xfffffffe) >>> 0) + 1;
}
