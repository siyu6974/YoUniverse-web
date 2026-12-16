import { describe, expect, it } from 'vitest';
import { GALACTIC, stale } from '../src/milkyway';
// @ts-expect-error a plain script
import { patchOf } from '../scripts/build-milky-way.mjs';

describe('the glow of the Milky Way', () => {
  it('has axes at right angles, with the centre of the galaxy in Sagittarius', () => {
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
    const [c, e, p] = GALACTIC;
    for (const v of [dot(c, e), dot(e, p), dot(c, p)]) expect(v).toBeCloseTo(0, 4);
    expect((Math.atan2(c[1], c[0]) * 180) / Math.PI + 360).toBeCloseTo(266.4, 1);
    // The Sun travels towards Cygnus, high in the northern sky.
    expect(e[2]).toBeGreaterThan(0.7);
  });

  it('is drawn again only once it would look different', () => {
    expect(stale([0, 0, 0], [0, 0, 250])).toBe(false);
    expect(stale([0, 0, 0], [0, 0, 500])).toBe(true);
    expect(stale([0, 0, 500], [0, 0, 505])).toBe(false);
    expect(stale([0, 0, 500], [0, 0, 100])).toBe(true);
    expect(stale([0, 0, 30000], [0, 0, 30100])).toBe(false);
    expect(stale([0, 0, 30000], [0, 0, 30400])).toBe(true);
  });

  it('finds the patch of sky a star is in, as Gaia numbers them', () => {
    const at = (ra: number, dec: number) => { const r = Math.PI / 180; return patchOf([Math.cos(dec * r) * Math.cos(ra * r), Math.cos(dec * r) * Math.sin(ra * r), Math.sin(dec * r)]); };
    // Each Gaia star id starts with its patch: Proxima and Barnard's star at epoch 2016.
    const patch = (id: bigint) => Number(id / 2n ** 43n);
    expect(at(217.392321, -62.676075)).toBe(patch(5853498713190525696n));
    expect(at(269.448503, 4.739420)).toBe(patch(4472832130942575872n));
  });
});
