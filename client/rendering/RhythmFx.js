// RhythmFx.js
// Full Court's rhythm, drawn on the floor: a ring under your player that fills
// with the meter (solid) and what you have riding (dashes ahead of it), words
// painted on the court when you chain, bank or lose it, and a burst of print
// dots on a level-up. Told what to show; never touches the match.

import { Container, Graphics, Text } from 'pixi.js';
import { FEEL, easeOutCubic, easeOutBack } from '../fx/feel.js';

const TAU = Math.PI * 2;
const TOP = -Math.PI / 2;

export class RhythmFx {
  constructor(floorLayer) {
    this.gfx = new Graphics();
    this.words = new Container();
    floorLayer.addChild(this.gfx, this.words);
    this.live = [];   // { node, age, tilt }
    this.bursts = []; // { x, y, age, color }
    this.free = Array.from({ length: FEEL.rhythm.maxWords }, () => {
      const t = new Text({
        text: '',
        style: { fontFamily: '"Arial Black", Impact, sans-serif', fontSize: 26, fontWeight: '900', fontStyle: 'italic', fill: 0xffffff, letterSpacing: 1 },
      });
      t.anchor.set(0.5);
      t.visible = false;
      this.words.addChild(t);
      return t;
    });
  }

  /** Paint a word on the floor at `at`. */
  say(text, at, color) {
    let node = this.free.pop();
    if (!node) node = this.live.shift().node;
    node.text = text;
    node.tint = color;
    node.visible = true;
    const half = node.width / 2 + 8;
    node.x = Math.max(half, Math.min(800 - half, at.x));
    node.y = Math.max(24, Math.min(376, at.y + 34));
    this.live.push({ node, age: 0, tilt: at.x < 400 ? -0.07 : 0.07 });
  }

  burst(at, color) {
    this.bursts.push({ x: at.x, y: at.y, age: 0, color });
    if (this.bursts.length > 3) this.bursts.shift();
  }

  update(dt, { at, meter = 0, riding = 0, level = 0, beat = null, still = false, scale = 1 } = {}) {
    const cfg = FEEL.rhythm;
    const g = this.gfx;
    g.clear();
    if (at && (meter > 0 || riding > 0)) {
      const color = cfg.colors[level];
      // Breathes out on each bounce, in time with the music.
      const r = cfg.ringRadius * scale + (beat != null && level > 0 && !still ? cfg.pulse * level * (1 - beat) ** 2 : 0);
      const full = TOP + (meter / 100) * TAU;
      g.circle(at.x, at.y, r).stroke({ width: 4, color: 0x140d08, alpha: 0.45 });
      if (meter > 0) arc(g, at, r, TOP, full).stroke({ width: 4, color, alpha: 0.95 });
      const tip = Math.min(TOP + TAU, full + (riding / 100) * TAU);
      for (let a = full + 0.06; a < tip; a += 0.2) arc(g, at, r, a, Math.min(tip, a + 0.11)).stroke({ width: 4, color: 0xfff3d6, alpha: 0.9 });
    }
    this.bursts = this.bursts.filter((b) => (b.age += dt) < cfg.burstLife);
    for (const b of this.bursts) {
      const t = b.age / cfg.burstLife;
      const reach = still ? 0.6 : easeOutCubic(t);
      for (let ring = 0; ring < 3; ring++) {
        const r = 20 + (34 + ring * 13) * reach;
        for (let i = 0; i < 18; i++) {
          const a = ((i + (ring % 2) / 2) / 18) * TAU;
          g.circle(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r, (3.4 - ring) * (1 - t)).fill({ color: b.color, alpha: 0.85 * (1 - t) });
        }
      }
    }
    this.live = this.live.filter((w) => {
      w.age += dt;
      const t = w.age / cfg.wordLife;
      if (t >= 1) { w.node.visible = false; this.free.push(w.node); return false; }
      const pop = still ? 1 : 0.6 + 0.4 * easeOutBack(Math.min(1, w.age / 0.16));
      w.node.rotation = w.tilt;
      w.node.scale.set(pop, pop * 0.82); // lying on the floor
      w.node.alpha = t < 0.6 ? 0.92 : 0.92 * (1 - (t - 0.6) / 0.4);
      return true;
    });
  }

  clear() {
    this.gfx.clear();
    this.bursts = [];
    for (const w of this.live) { w.node.visible = false; this.free.push(w.node); }
    this.live = [];
  }

  destroy() {
    this.gfx.destroy();
    this.words.destroy({ children: true });
    this.live = this.free = this.bursts = [];
  }
}

// Start each arc at its own first point, or Pixi joins it to the last one.
const arc = (g, at, r, from, to) => g.moveTo(at.x + Math.cos(from) * r, at.y + Math.sin(from) * r).arc(at.x, at.y, r, from, to);
