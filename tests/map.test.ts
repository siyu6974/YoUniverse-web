import { describe, expect, it } from 'vitest';
import { BASE, DEEP, shareAt, THIN } from '../src/edge';
import { edgeAlong, fitting, headingOf, inView, placer, POLE, rimOf, spotAt, tint, type Spot } from '../src/map';
import { add, cameraBasis, cross, dot, len, normalize, scale, sub } from '../src/math';

describe('the map of the known sky', () => {
  it('puts the rim where the warning starts', () => {
    for (const t of [DEEP, BASE]) { const r = rimOf(t); expect(shareAt(t, r)).toBeLessThan(THIN); expect(shareAt(t, r - 1)).toBeGreaterThanOrEqual(THIN); }
    expect(rimOf(DEEP)).toBeGreaterThan(rimOf(BASE));
  });
  it('measures the way to the edge in the direction faced', () => {
    expect(edgeAlong([0, 0, 0], [0, 1, 0], 2000)).toEqual({ inside: true, far: 2000 });
    expect(edgeAlong([1500, 0, 0], [1, 0, 0], 2000).far).toBeCloseTo(500);
    expect(edgeAlong([1500, 0, 0], [-1, 0, 0], 2000).far).toBeCloseTo(3500);
  });
  it('outside, measures the way back, and knows when there is none', () => {
    expect(edgeAlong([5000, 0, 0], [-1, 0, 0], 2000)).toEqual({ inside: false, far: 3000 });
    expect(edgeAlong([5000, 0, 0], [1, 0, 0], 2000).far).toBeNull();
    expect(edgeAlong([5000, 0, 0], [0, 1, 0], 2000).far).toBeNull();
  });
  const east = normalize(cross(POLE, [1, 0, 0])), ahead = normalize(cross(east, POLE));
  it('shows height above the floor as up, and what is ahead further back', () => {
    const at = placer({ ahead, turn: 0, tilt: 0.5, k: 0.1, x: 100, y: 100 }), sun = at([0, 0, 0]);
    expect([sun.x, sun.y]).toEqual([100, 100]);
    expect(at(scale(POLE, 500)).y).toBeLessThan(100);
    expect(at(scale(POLE, 500)).x).toBeCloseTo(100);
    const far = at(scale(ahead, 500));
    expect(far.y).toBeLessThan(100);
    expect(far.deep).toBeCloseTo(500);
    expect(at(scale(cross(ahead, POLE), 500)).x).toBeCloseTo(150); // to the right
  });
  it('has what is faced at the back for every way of looking, and holds still where there is none', () => {
    for (let yaw = 0; yaw < 6.28; yaw += 0.1) for (let pitch = -1.5; pitch <= 1.5; pitch += 0.1) {
      const f = cameraBasis(yaw, pitch).forward, flat = len(sub(f, scale(POLE, dot(f, POLE))));
      if (flat > 0.15) expect(dot(headingOf(f, east), f)).toBeCloseTo(flat, 6);
      else expect(headingOf(f, east)).toEqual(east);
    }
    expect(len(headingOf(POLE))).toBeCloseTo(1); // looking straight up as the app opens
  });
  it('shows what the screen shows, as far as the edge of the known sky', () => {
    const B = cameraBasis(1, 0.4), see = (pos: [number, number, number]) => ({ pos, ...B, half: Math.atan(Math.tan(0.5) * 0.5), tall: Math.tan(0.5), rim: 2000 }); // an upright phone
    const v = see([300, 200, -500]), ahead = inView(v, 0, 0), top = inView(v, 0, 1), side = inView(v, 1, 0);
    const turned = (p: typeof ahead) => Math.acos(Math.min(1, dot(normalize(sub(p.end, v.pos)), B.forward)));
    expect(turned(ahead)).toBeCloseTo(0);
    expect(turned(top)).toBeCloseTo(0.5);
    expect(turned(side)).toBeCloseTo(v.half);
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) expect(len(inView(v, x, y).end)).toBeCloseTo(2000);
    // From outside it is even, though some of it misses the known sky.
    const out = see(add([0, 0, 0], scale(B.forward, -5000)) as [number, number, number]);
    for (const x of [-1, 0, 1]) expect(len(sub(inView(out, x, 1).end, out.pos))).toBeCloseTo(3000);
  });
  it('makes room for a visitor outside the known sky', () => {
    expect(fitting(100, 2000, [500, 0, 0])).toBeCloseTo(0.05);
    expect(fitting(-40, 2000, [0, 0, 0])).toBeGreaterThan(0); // a window only a few lines high
    expect(fitting(100, 2000, [10000, 0, 0]) * len([10000, 0, 0])).toBeLessThan(100);
  });
  it('finds what was tapped by its dot or its name', () => {
    const spot = (name: string, x: number, wide: number): Spot => ({ thing: { pos: [0, 0, 0], name, kind: 'star' }, x, y: 50, name: { x: x + 9, w: wide } });
    const spots = [spot('Rigel', 20, 30), spot('Deneb', 100, 40)];
    expect(spotAt(spots, 24, 52, 12)?.name).toBe('Rigel');
    expect(spotAt(spots, 130, 52, 12)?.name).toBe('Deneb');
    expect(spotAt(spots, 130, 80, 12)).toBeUndefined();
    expect(spotAt([...spots, spot('Vega', 135, 10)], 118, 52, 24)?.name).toBe('Deneb'); // its name is under the finger, Vega only near
  });
  it('turns red close to the edge and beyond it', () => {
    const red = tint({ inside: false, far: null });
    expect(tint({ inside: true, far: 300 })).toBe(red);
    expect(new Set([red, tint({ inside: true, far: 800 }), tint({ inside: true, far: 2000 })]).size).toBe(3);
  });
});
