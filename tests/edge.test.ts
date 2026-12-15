import { describe, expect, it } from 'vitest';
import { baseCoverage, coverage, overlap } from '../src/edge';

const BANDS = [[-10, -2, 9785], [-2, -1, 9785], [-1, 0, 9785], ...[0, 1, 2, 3, 4, 5].map((m) => [m, m + 1, 3262])].map(([lo, hi, extent]) => ({ magMin: lo, magSpan: hi - lo, extent }));

describe('how much of the sky the catalogue holds', () => {
  it('measures the shared part of two balls', () => {
    expect(overlap(0, 1, 2)).toBe(1);
    expect(overlap(4, 1, 2)).toBe(0);
    expect(overlap(0.5, 4, 1)).toBeCloseTo(1 / 64);
    expect(overlap(1, 1, 1)).toBeCloseTo(5 / 16);
    expect(overlap(1.0000001, 1, 2)).toBeCloseTo(1, 4);
  });
  it('is whole around the Sun and only falls on the way out', () => {
    expect(coverage(0, BANDS)).toBe(1);
    expect(coverage(1500, BANDS)).toBeGreaterThan(0.98);
    let last = 1;
    for (let d = 0; d < 20000; d += 100) { const c = coverage(d, BANDS); expect(c).toBeLessThanOrEqual(last + 1e-9); last = c; }
    expect(last).toBe(0);
  });
  it('knows how little the base catalogue holds by itself', () => {
    expect(baseCoverage(0)).toBe(1); expect(baseCoverage(400)).toBeCloseTo(0.79); expect(baseCoverage(9999)).toBe(0);
  });
});
