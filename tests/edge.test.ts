import { describe, expect, it } from 'vitest';
import { BASE, DEEP, shareAt, THIN } from '../src/edge';

describe('how much of the sky the catalogue holds', () => {
  it('reads between the measured distances and stays level past the last one', () => {
    const t: [number, number][] = [[0, 1], [100, 0.5], [200, 0.1]];
    expect([0, 50, 100, 150, 200, 9999].map((d) => +shareAt(t, d).toFixed(3))).toEqual([1, 0.75, 0.5, 0.3, 0.1, 0.1]);
  });
  it('never rises on the way out, and the deep sky reaches further before it gets thin', () => {
    for (const t of [DEEP, BASE]) for (let i = 1; i < t.length; i++) { expect(t[i][0]).toBeGreaterThan(t[i - 1][0]); expect(t[i][1]).toBeLessThanOrEqual(t[i - 1][1]); }
    const thinAt = (t: typeof DEEP) => { let d = 0; while (shareAt(t, d) >= THIN) d += 10; return d; };
    expect(thinAt(BASE)).toBeLessThan(1000);
    expect(thinAt(DEEP)).toBeGreaterThan(1400);
  });
});
