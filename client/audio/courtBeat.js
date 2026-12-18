/**
 * courtBeat.js — the Full Court music: one original 92 BPM loop in layers that
 * open up with your rhythm level (client/moba/rhythm.js).
 *
 *   0 cold     drums and bass, heard through a wall
 *   1 warm     the filter opens: full drums, hats, bass, a little dust
 *   2 cooking  chord stabs and the crowd clapping on two and four
 *
 * Your dribble is scheduled on the same grid, and short court sounds can be
 * nudged onto it (snapTime). Everything is synthesized; there are no samples.
 * sfx.js owns the AudioContext and passes its building blocks in.
 */

export const BPM = 92;
export const SIXTEENTH = 60 / BPM / 4;
export const SNAP = 0.045; // s: the most a sound may wait for the beat
const LOOKAHEAD = 0.1;

/** `t`, or the next grid line if it is at most `within` seconds away. */
export function snapTime(t, origin, step = SIXTEENTH / 2, within = SNAP) {
  const n = (t - origin) / step;
  const wait = (Math.ceil(n - 1e-6) - n) * step;
  return wait > 0 && wait <= within ? t + wait : t;
}

/** 0..1 through the current dribble; 0 is the ball hitting the floor. Two sixteenths a bounce. */
export function bouncePhase(t, origin, step = SIXTEENTH * 2) {
  const n = (t - origin) / step;
  return n - Math.floor(n);
}

// D minor, two bars: [sixteenth, Hz, length in sixteenths]
const BASS = [[0, 73.4, 3], [6, 73.4, 1], [10, 87.3, 2], [13, 98, 2], [16, 58.3, 3], [22, 58.3, 1], [26, 65.4, 2], [29, 69.3, 2]];
const STABS = [[3, [293.7, 349.2, 440]], [11, [293.7, 349.2, 523.3]], [19, [233.1, 293.7, 349.2]], [27, [261.6, 329.6, 392]]];
const KICK = new Set([0, 7, 10, 16, 23, 26]);
const CLOSED = 420;   // Hz: the wall
const OPEN = 16000;

export function createCourtBeat({ ensure, getCtx, getMaster, tone, noise, volume }) {
  let timer = null;
  let origin = 0;
  let next = 0;
  let step = 0;
  let level = 0;
  let carrying = false;
  let aura = null; // the signature ruling the court: 'limitless' | 'fastbreak' | 'wall'
  let nodes = null;

  function build() {
    if (nodes) return nodes;
    const ctx = getCtx();
    const gain = (v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const bus = gain(0.0001);
    const duck = gain(1);
    const wall = ctx.createBiquadFilter();
    wall.type = 'lowpass';
    wall.frequency.value = CLOSED;
    const low = gain(1);
    const top = gain(0);
    low.connect(wall);
    top.connect(wall);
    wall.connect(duck).connect(bus).connect(getMaster());
    nodes = { bus, duck, wall, low, top };
    return nodes;
  }

  const ramp = (param, v, at, tc) => {
    param.cancelScheduledValues(at);
    param.setTargetAtTime(v, at, tc);
  };

  function hit(s, t) {
    const { low, top } = nodes;
    const beat = s % 16;
    if (KICK.has(s)) tone(t, { freq: 130, to: 44, dur: 0.2, gain: 0.55, bus: low });
    if (beat === 4 || beat === 12) {
      noise(t, { dur: 0.13, gain: 0.24, freq: 1700, q: 0.7, bus: low });
      tone(t, { freq: 205, to: 150, dur: 0.07, gain: 0.14, bus: low });
      // The crowd claps along: a few loose hands, not one machine.
      for (const off of [0, 0.011, 0.024]) noise(t + off, { dur: 0.07, gain: 0.09, freq: 1250, q: 1.6, bus: top });
    }
    if (level > 0 && s % 2 === 0) noise(t, { dur: 0.03, gain: s % 4 ? 0.07 : 0.045, type: 'highpass', freq: 8500, bus: low });
    if (level > 0 && Math.random() < 0.12) noise(t, { dur: 0.012, gain: 0.05, type: 'highpass', freq: 3000, bus: low }); // dust on the record
    for (const [at, f, len] of BASS) if (at === s) tone(t, { freq: f, dur: SIXTEENTH * len, gain: 0.34, type: 'triangle', attack: 0.01, bus: low });
    for (const [at, chord] of STABS) if (at === s) chord.forEach((f) => tone(t, { freq: f, dur: 0.16, gain: 0.07, type: 'sawtooth', bus: top }));
    // A live signature changes the room: The Wall is a low drone under the
    // bass, Limitless a shimmer above it, Fast Break doubles the hats.
    if (aura === 'wall' && s % 8 === 0) tone(t, { freq: 36.7, dur: SIXTEENTH * 8, gain: 0.5, attack: 0.08, bus: low });
    if (aura === 'limitless' && s % 4 === 2) tone(t, { freq: s % 8 === 2 ? 1174.7 : 1396.9, dur: 0.3, gain: 0.05, attack: 0.03, bus: low });
    if (aura === 'fastbreak') noise(t, { dur: 0.025, gain: s % 2 ? 0.09 : 0.05, type: 'highpass', freq: 7000, bus: low });
    if (carrying && s % 2 === 0) {
      tone(t, { freq: 118, to: 58, dur: 0.09, gain: 0.3 });
      noise(t, { dur: 0.025, gain: 0.07, type: 'lowpass', freq: 1500 });
    }
  }

  function schedule() {
    const now = getCtx().currentTime;
    // A throttled tab falls behind: skip the missed steps, keep the grid.
    if (next < now) {
      const missed = Math.ceil((now - next) / SIXTEENTH);
      step += missed;
      next += missed * SIXTEENTH;
    }
    while (next < now + LOOKAHEAD) {
      hit(step % 32, next);
      step++;
      next += SIXTEENTH;
    }
  }

  const live = () => !!timer && getCtx().state === 'running';

  return {
    start() {
      if (timer || !ensure()) return;
      build();
      const now = getCtx().currentTime;
      origin = now + 0.06;
      next = origin;
      step = 0;
      ramp(nodes.duck.gain, 1, now, 0.02);
      ramp(nodes.bus.gain, volume(), now, 0.3);
      timer = setInterval(schedule, 25);
    },
    stop() {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
      carrying = false;
      aura = null;
      ramp(nodes.bus.gain, 0.0001, getCtx().currentTime, 0.15);
    },
    get playing() { return !!timer; },
    syncVolume() { if (timer) ramp(nodes.bus.gain, volume(), getCtx().currentTime, 0.1); },
    setAura(id) { aura = id || null; },
    /** A player's own phrase, when they call their signature (client/moba/signature.js). */
    call({ id, notes }, mine = true) {
      if (!timer) return;
      const t = this.snap(getCtx().currentTime + 0.005);
      const type = id === 'wall' ? 'sawtooth' : id === 'fastbreak' ? 'square' : 'triangle';
      const oct = id === 'wall' ? 0.25 : 1;
      const gain = (id === 'limitless' ? 0.16 : 0.08) * (mine ? 1 : 0.5);
      notes.forEach((f, i) => tone(t + i * SIXTEENTH, { freq: f * oct, dur: i === 3 ? 0.5 : 0.16, gain, type }));
    },
    setCarrying(v) { carrying = !!v; },
    setLevel(l) {
      level = l;
      if (!timer) return;
      const now = getCtx().currentTime;
      ramp(nodes.wall.frequency, l > 0 ? OPEN : CLOSED, now, 0.12);
      ramp(nodes.top.gain, l > 1 ? 1 : 0, now, 0.06);
    },
    /** The shot is up: everything stops until it lands (or `max` seconds pass). */
    hush(max = 1.6) {
      if (!timer) return;
      const now = getCtx().currentTime;
      ramp(nodes.duck.gain, 0.0001, now, 0.02);
      nodes.duck.gain.setTargetAtTime(1, now + max, 0.05);
    },
    release() { if (timer) ramp(nodes.duck.gain, 1, getCtx().currentTime, 0.02); },
    /** The shot that was hushed goes in. */
    drop() {
      if (!timer) return;
      this.release();
      const t = getCtx().currentTime + 0.005;
      tone(t, { freq: 98, to: 32, dur: 0.75, gain: 0.5 });
      STABS[0][1].forEach((f) => tone(t, { freq: f, dur: 0.5, gain: 0.07, type: 'sawtooth', attack: 0.01 }));
    },
    /** You lost it: the record winds down and the room goes dull for a moment. */
    fall(hold = 1.5) {
      if (!timer) return;
      this.release();
      const t = getCtx().currentTime;
      tone(t, { freq: 320, to: 48, dur: 0.55, gain: 0.12, type: 'sawtooth' });
      noise(t, { dur: 0.3, gain: 0.14, freq: 2600, to: 300, q: 2 });
      ramp(nodes.wall.frequency, 220, t, 0.05);
      nodes.wall.frequency.setTargetAtTime(level > 0 ? OPEN : CLOSED, t + hold, 0.3);
    },
    /** When a short sound asked for now should play. */
    snap(t) { return live() ? snapTime(t, origin) : t; },
    /** 0..1 for the drawn dribble, or null to let the renderer keep its own time. */
    bounce() { return live() ? bouncePhase(getCtx().currentTime, origin) : null; },
  };
}
