// CourtLight.js
// Full Court's lighting and print effects:
//   a signature (R) dims the floor and lights its owner;
//   a big shot brings printed dots in from the edges of the frame;
//   when it lands, the colors split for a moment.
// The colour split is a full-screen filter, so it is attached only while it runs.

import { Graphics } from 'pixi.js';
import { RGBSplitFilter } from 'pixi-filters';
import { FEEL } from '../fx/feel.js';

const W = 800;
const H = 400;

export class CourtLight {
  constructor(floorLayer, stage, camera) {
    this.camera = camera;
    this.floor = new Graphics();
    floorLayer.addChildAt(this.floor, 0);
    this.lit = 0;
    this.last = null;

    // Dots grow toward the edge of the frame and leave the middle clear.
    this.dots = new Graphics();
    const gap = 12;
    for (let row = 0, y = gap / 2; y < H; row++, y += gap) {
      for (let x = row % 2 ? gap : gap / 2; x < W; x += gap) {
        const edge = Math.max(Math.abs(x - W / 2) / (W / 2), Math.abs(y - H / 2) / (H / 2));
        const r = (edge - 0.66) * 17;
        if (r > 0.5) this.dots.circle(x, y, r);
      }
    }
    this.dots.fill({ color: 0x1a0d08 });
    this.dots.alpha = 0;
    this.dots.visible = false;
    stage.addChild(this.dots);

    this.split = new RGBSplitFilter({ red: { x: 0, y: 0 }, green: { x: 0, y: 0 }, blue: { x: 0, y: 0 } });
    this.hitLeft = 0;
  }

  /** A big one went in. */
  hit() { this.hitLeft = FEEL.bigShot.splitLife; }

  update(dt, { signature = null, light = null, big = false, still = false } = {}) {
    const cfg = FEEL.bigShot;
    const ease = (from, to, rate) => from + (to - from) * (1 - Math.exp(-rate * dt));

    // Floor light: fades in on the call, out when it ends.
    if (signature && light) this.last = { x: signature.x, y: signature.y, ...light };
    this.lit = ease(this.lit, signature && light ? 1 : 0, 6);
    this.floor.clear();
    if (this.lit > 0.02 && this.last) {
      const l = this.last;
      this.floor.rect(0, 0, W, H).fill({ color: 0x0b0714, alpha: l.dim * this.lit });
      for (let i = 4; i >= 1; i--) this.floor.circle(l.x, l.y, (l.radius * i) / 4).fill({ color: l.color, alpha: 0.085 * this.lit });
    }

    this.dots.alpha = ease(this.dots.alpha, big ? cfg.dots : 0, big ? 7 : 5);
    this.dots.visible = this.dots.alpha > 0.01;

    this.hitLeft = Math.max(0, this.hitLeft - dt);
    const on = this.hitLeft > 0 && !still;
    if (on) {
      const s = cfg.split * (this.hitLeft / cfg.splitLife) ** 2;
      this.split.red = { x: -s, y: 0 };
      this.split.blue = { x: s, y: 0 };
    }
    if (on !== !!this.camera.filters?.length) this.camera.filters = on ? [this.split] : [];
  }

  clear() {
    this.lit = 0;
    this.hitLeft = 0;
    this.last = null;
    this.floor.clear();
    this.dots.alpha = 0;
    this.dots.visible = false;
    this.camera.filters = [];
  }

  destroy() {
    this.camera.filters = [];
    this.split.destroy();
    this.floor.destroy();
    this.dots.destroy();
  }
}
