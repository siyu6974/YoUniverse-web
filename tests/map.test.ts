import { describe, expect, it } from 'vitest';
import { BASE, DEEP, shareAt, THIN } from '../src/edge';
import { edgeAlong, rimOf, sunMark, tint } from '../src/map';

describe('the round map', () => {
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
  it('marks the way back to the Sun once it is off the map', () => {
    const v = { right: [1, 0, 0], up: [0, 0, 1], forward: [0, 1, 0] } as const, mark = (pos: [number, number, number]) => sunMark({ pos, right: [...v.right], up: [...v.up], forward: [...v.forward] });
    expect(mark([500, 0, 300])).toBe('on');
    expect(mark([0, -5000, 0])).toBe('rim');
    expect(mark([0, 0, 9000])).toBe('below'); // it would otherwise sit under the arrow, as if the visitor were there
    expect(mark([300, 0, -9000])).toBe('above');
  });
  it('turns red close to the edge and beyond it', () => {
    const red = tint({ inside: false, far: null });
    expect(tint({ inside: true, far: 300 })).toBe(red);
    expect(new Set([red, tint({ inside: true, far: 800 }), tint({ inside: true, far: 2000 })]).size).toBe(3);
  });
});
