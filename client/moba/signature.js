/**
 * signature.js — what makes each player's signature (R) look and sound like
 * theirs. The light follows the kind of signature; the call is a short phrase
 * of the player's own. Presentation only: reads the frame, changes nothing.
 */
import { SIGNATURES, signatureStat } from './kits.js';

// Lights sit on the team-neutral side of the palette, so red and blue still mean teams.
export const LIGHTS = {
  limitless: { color: 0xffd76a, radius: 78, dim: 0.2 },  // a spotlight
  fastbreak: { color: 0x7dffc4, radius: 60, dim: 0.1 },  // the floor runs
  wall: { color: 0xb08cff, radius: 112, dim: 0.28 },     // the lights go down
};

const PENTATONIC = [293.7, 349.2, 392, 440, 523.3, 587.3, 698.5]; // D minor, like the music

/** Four notes that belong to this player: same player, same phrase, every game. */
export function phraseFor(player) {
  let h = 2166136261;
  for (const c of `${player.id}:${player.name}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const notes = [];
  let at = h % PENTATONIC.length;
  for (let i = 0; i < 4; i++) {
    notes.push(PENTATONIC[at]);
    at = (at + 1 + ((h >>> (4 + i * 5)) % (PENTATONIC.length - 1))) % PENTATONIC.length; // never the same note twice running
  }
  return { id: SIGNATURES[signatureStat(player)].id, notes };
}

/** The signature that rules the court this frame: the one with the most time left. */
export function liveSignature(players) {
  let best = null;
  for (const p of players) {
    const b = p.anim && p.anim.buffs;
    if (!b) continue;
    for (const id of ['limitless', 'wall', 'fastbreak']) {
      const left = b[id] || 0;
      if (left <= 0) continue;
      // Fast Break lights a whole team: credit its first player, whoever called it.
      if (!best || left > best.left) best = { id, left, x: p.x + 15, y: p.y + 15 };
    }
  }
  return best;
}
