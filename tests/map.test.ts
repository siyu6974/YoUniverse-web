import { describe, expect, it } from 'vitest';
import { BASE, DEEP, shareAt, THIN } from '../src/edge';
import { edgeAlong, rimOf, tint } from '../src/map';

describe('the round map', () => {
  it('puts the rim where the warning starts', () => {
    for (const t of [DEEP, BASE]) { const r = rimOf(t); expect(shareAt(t, r)).toBeLessThan(THIN); expect(shareAt(t, r - 10)).toBeGreaterThanOrEqual(THIN); }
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
  it('turns red close to the edge and beyond it', () => {
    const red = tint({ inside: false, far: null });
    expect(tint({ inside: true, far: 300 })).toBe(red);
    expect(new Set([red, tint({ inside: true, far: 800 }), tint({ inside: true, far: 2000 })]).size).toBe(3);
  });
});
