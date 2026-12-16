import { describe, expect, it } from 'vitest';
import { cameraBasis, dot, len, normalize, sub, type Vec3 } from '../src/math';
import { figureCentre, Orbit } from '../src/orbit';

const up: Vec3 = [0, 0, 1], stars: Vec3[] = [[500, 60, 40], [500, -60, 40], [700, 0, -60], [20, 0, 0]];

describe('circling a figure', () => {
  it('finds the middle without being misled by one near star', () => {
    const c = figureCentre([0, 0, 0], stars);
    expect(c[0]).toBeGreaterThan(450);
    expect(Math.abs(c[1])).toBeLessThan(5);
  });

  const centre: Vec3 = [400, 100, 50], start = { pos: [0, 0, 0] as Vec3, yaw: 2, pitch: -0.5, up }, far = len(centre);

  it('starts from where the visitor is and looks, without a jump', () => {
    const at = new Orbit(centre, far, start).step(1e-6, up);
    expect(len(at.pos)).toBeLessThan(0.01);
    expect(Math.cos(at.yaw - start.yaw)).toBeCloseTo(1, 4);
    expect(at.pitch).toBeCloseTo(-0.5, 4);
  });

  it('keeps its distance and ends up looking at the middle while moving round', () => {
    const o = new Orbit(centre, far, start);
    let at = o.step(0.02, up);
    for (let i = 0; i < 500; i++) at = o.step(0.02, up);
    expect(len(sub(at.pos, centre))).toBeCloseTo(far, 6);
    expect(len(at.pos)).toBeGreaterThan(200);
    expect(dot(cameraBasis(at.yaw, at.pitch, up).forward, normalize(sub(centre, at.pos)))).toBeCloseTo(1, 6);
  });

  it('comes down from near the pole, where going round would only spin the view, until the visitor takes over', () => {
    const high = new Orbit([10, 0, 400], 400, { pos: [0, 0, 0], yaw: 0, pitch: 1.5, up });
    for (let i = 0; i < 1500; i++) high.step(0.02, up);
    expect(high.pitch).toBeLessThan(0.8);
    const held = new Orbit([10, 0, 400], 400, { pos: [0, 0, 0], yaw: 0, pitch: 1.5, up });
    held.turn(0.1, -0.3);
    const was = held.pitch;
    for (let i = 0; i < 1500; i++) held.step(0.02, up);
    expect(held.pitch).toBe(was);
  });

  it('follows a middle that moves, softly, and keeps it above a card at every zoom', () => {
    const o = new Orbit(centre, far, start), to: Vec3 = [400, 200, 50];
    o.step(0.02, up);
    o.aim = to;
    const a = o.step(0.02, up).pos, b = o.step(0.02, up).pos;
    expect(len(sub(a, b))).toBeLessThan(12);
    for (let i = 0; i < 300; i++) o.step(0.02, up);
    expect(len(sub(o.step(0.02, up).pos, to))).toBeCloseTo(far, 2);
    expect(o.step(0, up, 0.2).pitch - o.step(0, up, 0.05).pitch).toBeCloseTo(-0.15, 6);
  });

  it('follows the hand, then waits before moving on, and stays still when asked to', () => {
    const o = new Orbit(centre, far, start), yaw = o.yaw;
    o.turn(0.5, 0);
    o.step(1, up);
    expect(o.yaw).toBeCloseTo(yaw + 0.5, 6);
    for (let i = 0; i < 100; i++) o.step(0.02, up);
    expect(o.yaw).toBeGreaterThan(yaw + 0.51);
    const s = new Orbit(centre, far, start, 0, true), was = s.yaw;
    s.step(1, up);
    expect(s.yaw).toBe(was);
  });
});
