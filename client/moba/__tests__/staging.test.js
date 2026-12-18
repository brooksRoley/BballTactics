/** Camera and signatures: node client/moba/__tests__/staging.test.js */
import assert from 'node:assert/strict';
import { REST, VIEW, easeCamera, framed, inFrame, toCourt, toStage } from '../../fx/camera.js';
import { LIGHTS, liveSignature, phraseFor } from '../signature.js';
import { SIGNATURES } from '../kits.js';
import { roster } from './helpers.js';

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

test('a tap lands where it looks like it lands, at any zoom', () => {
  const cam = framed({ x: 700, y: 150, zoom: 1.28 });
  for (const p of [{ x: 500, y: 60 }, { x: 780, y: 200 }]) {
    const back = toCourt(cam, toStage(cam, p));
    assert.ok(Math.hypot(back.x - p.x, back.y - p.y) < 1e-9);
  }
  assert.deepEqual(toCourt(REST, { x: 123, y: 45 }), { x: 123, y: 45 });
});

test('the frame never leaves the court, and the camera comes all the way home', () => {
  let cam = { ...REST };
  for (let i = 0; i < 120; i++) {
    cam = easeCamera(cam, { x: 790, y: 10, zoom: 1.28 }, 1 / 60);
    const a = toCourt(cam, { x: 0, y: 0 });
    const b = toCourt(cam, { x: VIEW.w, y: VIEW.h });
    assert.ok(a.x >= -1e-9 && a.y >= -1e-9 && b.x <= VIEW.w + 1e-9 && b.y <= VIEW.h + 1e-9);
  }
  assert.ok(cam.zoom > 1.2);
  for (let i = 0; i < 180; i++) cam = easeCamera(cam, REST, 1 / 60);
  assert.deepEqual(cam, REST);
});

test('words stay where the camera can see them', () => {
  const cam = framed({ x: 700, y: 150, zoom: 1.28 });
  const at = toStage(cam, inFrame(cam, { x: 50, y: 390 }, 110, 50));
  assert.ok(at.x > 100 && at.x < 700 && at.y > 40 && at.y < 360);
  assert.deepEqual(inFrame(cam, { x: 650, y: 150 }, 110, 50), { x: 650, y: 150 });
});

test('every player has a phrase of their own, the same every time', () => {
  const phrases = roster.map((p) => `${phraseFor(p).id}:${phraseFor(p).notes.join()}`);
  assert.deepEqual(phrases, roster.map((p) => `${phraseFor(p).id}:${phraseFor(p).notes.join()}`));
  assert.equal(new Set(phrases).size, roster.length, 'two players share a phrase');
  for (const s of Object.values(SIGNATURES)) assert.ok(LIGHTS[s.id], `${s.id} has a light`);
});

test('the court follows the signature with the most time left', () => {
  const p = (x, buffs) => ({ x, y: 100, anim: { buffs } });
  assert.equal(liveSignature([p(1, { burst: 2, wall: 0 })]), null);
  const live = liveSignature([p(100, { wall: 2 }), p(300, { limitless: 5 })]);
  assert.deepEqual([live.id, live.x], ['limitless', 315]);
});

console.log(`${passed} passed`);
