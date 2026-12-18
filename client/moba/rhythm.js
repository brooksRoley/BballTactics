/**
 * rhythm.js — Full Court's momentum meter: string moves together, then score
 * to keep them.
 *
 * A move with the ball puts points in your pocket ("riding"). Scoring banks
 * them into the meter; a miss drops them; getting stripped drops them and
 * costs you some meter too. The meter sets a level (0 cold, 1 warm, 2 cooking)
 * that the music, the ring under your player and the ball trail all follow.
 *
 * Presentation only: it reads match events and changes no rule, no odds and no
 * RNG draw, so a match replays the same with or without it. Pure functions:
 * each returns a new state plus the `cue` it caused, for sound and effects.
 */

export const RHYTHM = {
  move: { Q: 8, W: 6, E: 6, R: 12 }, // points a move puts in your pocket
  chain: 0.5,          // each extra move in a chain is worth this much more
  repeat: 0.5,         // the same move twice running is worth half
  maxRiding: 45,
  perPoint: 6,         // per point scored, on top of what was riding
  assistShare: 0.5,    // a teammate scores while you have points riding
  steal: 14,           // you take the ball away
  stripped: 25,        // meter lost when you lose the ball
  answered: 5,         // meter lost when they score
  levels: [0, 35, 80], // meter needed for each level
  names: ['Cold', 'Warm', 'Cooking'],
};

const clamp100 = (v) => Math.max(0, Math.min(100, v));

export const levelOf = (meter, cfg = RHYTHM) => (meter >= cfg.levels[2] ? 2 : meter >= cfg.levels[1] ? 1 : 0);

export const startRhythm = () => ({ meter: 0, level: 0, riding: 0, links: 0, lastSlot: null, banked: 0, best: 0 });

const emptyPocket = { riding: 0, links: 0, lastSlot: null };

function settle(s, patch, cue) {
  const next = { ...s, ...patch };
  next.meter = clamp100(next.meter);
  next.level = levelOf(next.meter);
  return { state: next, cue: cue ? { ...cue, level: next.level, levelUp: next.level > s.level, levelDown: next.level < s.level } : null };
}

function bank(s, amount, kind) {
  const got = Math.round(amount);
  return settle(s, { ...emptyPocket, meter: s.meter + got, banked: s.banked + got, best: Math.max(s.best, got) }, { type: 'bank', kind, amount: got, links: s.links });
}

/**
 * @param s   state from startRhythm()
 * @param e   a match event (client/moba/match.js)
 * @param who { id, team, hasBall } the human, as of this frame
 * @returns {{ state: object, cue: object|null }}
 */
export function onRhythmEvent(s, e, who, cfg = RHYTHM) {
  const same = { state: s, cue: null };
  if (!e || !who) return same;
  const mine = e.playerId === who.id;
  switch (e.type) {
    case 'cast': {
      if (!mine || !who.hasBall) return same;
      const links = s.links + 1;
      const worth = (cfg.move[e.slot] || 0) * (1 + cfg.chain * (links - 1)) * (e.slot === s.lastSlot ? cfg.repeat : 1);
      const riding = Math.min(cfg.maxRiding, s.riding + Math.round(worth));
      return settle(s, { riding, links, lastSlot: e.slot }, { type: 'move', slot: e.slot, links, riding });
    }
    case 'make':
      if (mine) return bank(s, s.riding + e.points * cfg.perPoint, 'score');
      if (e.team === who.team) return s.riding ? bank(s, s.riding * cfg.assistShare, 'assist') : same;
      return settle(s, { ...emptyPocket, meter: s.meter - cfg.answered }, { type: 'answered' });
    case 'miss':
      return mine ? settle(s, emptyPocket, { type: 'miss', lost: s.riding }) : same;
    case 'steal':
      if (mine) return bank(s, cfg.steal, 'steal');
      if (e.victimId === who.id) return settle(s, { ...emptyPocket, meter: s.meter - cfg.stripped }, { type: 'stripped', lost: s.riding });
      return e.team === who.team ? same : settle(s, emptyPocket, null);
    case 'turnover':
      if (mine) return settle(s, { ...emptyPocket, meter: s.meter - cfg.stripped }, { type: 'stripped', lost: s.riding });
      return settle(s, emptyPocket, null);
    case 'rebound':
    case 'period':
      // The possession is over for your pocket unless your side kept the ball.
      return e.team === who.team ? same : settle(s, emptyPocket, null);
    default:
      return same;
  }
}

/** Hold a 0..1 pose progress on a few drawn frames, so a big move snaps from pose to pose. */
export const onTwos = (t, frames = 4) => (t <= 0 ? 0 : Math.min(1, Math.ceil(t * frames) / frames));
