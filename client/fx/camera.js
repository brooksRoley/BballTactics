/**
 * camera.js — the Full Court camera: at rest it shows the whole court; on a
 * big shot it leans in on the ball and the rim, then eases back. Pure math, so
 * taps can be mapped back through it: you keep control the whole time.
 */
export const VIEW = { w: 800, h: 400 };
export const REST = { x: VIEW.w / 2, y: VIEW.h / 2, zoom: 1 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Keep the frame inside the court, so a zoom never shows past the baseline. */
export function framed({ x, y, zoom }) {
  const z = Math.max(1, zoom);
  const hw = VIEW.w / 2 / z;
  const hh = VIEW.h / 2 / z;
  return { x: clamp(x, hw, VIEW.w - hw), y: clamp(y, hh, VIEW.h - hh), zoom: z };
}

/** Ease `cam` toward `target`, the same at any frame rate. Snaps to rest when nearly there. */
export function easeCamera(cam, target, dt, rate = 5) {
  const k = 1 - Math.exp(-rate * Math.max(0, dt));
  const next = {
    x: cam.x + (target.x - cam.x) * k,
    y: cam.y + (target.y - cam.y) * k,
    zoom: cam.zoom + (target.zoom - cam.zoom) * k,
  };
  if (target.zoom === 1 && next.zoom < 1.002) return { ...REST };
  return framed(next);
}

/** The nearest point to `p` that the camera shows, `mx`/`my` px in from its edge. */
export function inFrame(cam, p, mx = 0, my = 0) {
  const hw = Math.max(0, VIEW.w / 2 / cam.zoom - mx);
  const hh = Math.max(0, VIEW.h / 2 / cam.zoom - my);
  return { x: clamp(p.x, cam.x - hw, cam.x + hw), y: clamp(p.y, cam.y - hh, cam.y + hh) };
}

/** Where a court point is drawn, in 800x400 stage pixels. */
export const toStage = (cam, p) => ({ x: VIEW.w / 2 + (p.x - cam.x) * cam.zoom, y: VIEW.h / 2 + (p.y - cam.y) * cam.zoom });
/** The court point under a stage pixel. */
export const toCourt = (cam, p) => ({ x: cam.x + (p.x - VIEW.w / 2) / cam.zoom, y: cam.y + (p.y - VIEW.h / 2) / cam.zoom });
