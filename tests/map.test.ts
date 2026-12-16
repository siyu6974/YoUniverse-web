import { describe, expect, it } from 'vitest';
import { BASE, DEEP, shareAt, THIN } from '../src/edge';
import { edgeAlong, fitting, headingOf, placer, POLE, rimOf, spotAt, tint, type Spot } from '../src/map';
import { cross, dot, len, normalize, scale, type Vec3 } from '../src/math';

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
  it('keeps its bearing when the visitor looks straight up or down', () => {
    const look = (tilt: number) => { const f: Vec3 = normalize([0, 1, 2].map((i) => ahead[i] * Math.cos(tilt) + POLE[i] * Math.sin(tilt)) as Vec3), u = [0, 1, 2].map((i) => POLE[i] * Math.cos(tilt) - ahead[i] * Math.sin(tilt)) as Vec3; return headingOf(f, u); };
    for (const t of [-1.6, -1.5, -0.5, 0, 1, 1.55, 1.6]) expect(dot(look(t), ahead)).toBeCloseTo(1, 6);
  });
  it('makes room for a visitor outside the known sky', () => {
    expect(fitting(100, 2000, [500, 0, 0])).toBeCloseTo(0.05);
    expect(fitting(100, 2000, [10000, 0, 0]) * len([10000, 0, 0])).toBeLessThan(100);
  });
  it('finds what was tapped by its dot or its name', () => {
    const spot = (name: string, x: number, wide: number): Spot => ({ thing: { pos: [0, 0, 0], name, kind: 'star' }, x, y: 50, name: { x: x + 9, w: wide } });
    const spots = [spot('Rigel', 20, 30), spot('Deneb', 100, 40)];
    expect(spotAt(spots, 24, 52, 12)?.name).toBe('Rigel');
    expect(spotAt(spots, 130, 52, 12)?.name).toBe('Deneb');
    expect(spotAt(spots, 130, 80, 12)).toBeUndefined();
  });
  it('turns red close to the edge and beyond it', () => {
    const red = tint({ inside: false, far: null });
    expect(tint({ inside: true, far: 300 })).toBe(red);
    expect(new Set([red, tint({ inside: true, far: 800 }), tint({ inside: true, far: 2000 })]).size).toBe(3);
  });
});
