import type { DeepBand } from './deep';

/** Share of a ball of radius `r`, centred `d` away, that lies inside a ball of radius `R`. */
export function overlap(d: number, r: number, R: number): number {
  if (d + r <= R) return 1;
  if (d >= R + r) return 0;
  if (d + R <= r) return (R / r) ** 3;
  const lens = (Math.PI * (R + r - d) ** 2 * (d * d + 2 * d * (r + R) - 3 * (r - R) ** 2)) / (12 * d);
  return lens / ((4 / 3) * Math.PI * r ** 3);
}

/** Stars seen by the naked eye from the Sun, by absolute magnitude: [from, to, how many, how far such a star can be seen]. */
const EYE: [number, number, number, number][] = [[-5, -4, 81, 4714], [-4, -3, 192, 2975], [-3, -2, 425, 1877], [-2, -1, 884, 1184], [-1, 0, 1405, 747], [0, 1, 1790, 471], [1, 2, 952, 297], [2, 3, 585, 188], [3, 4, 298, 118], [4, 5, 120, 75], [5, 6, 42, 47]];

/**
 * Share of the stars a naked eye would see that the catalogue holds, for someone `d` light-years from the Sun.
 * The deep sky knows every star of a given brightness out to a given distance. A visitor near that limit sees stars on one
 * side only, so what counts is how much of the space they can see lies inside it.
 */
export function coverage(d: number, bands: Pick<DeepBand, 'magMin' | 'magSpan' | 'extent'>[]): number {
  let have = 0, all = 0;
  for (const [lo, hi, stars, reach] of EYE) {
    const mid = (lo + hi) / 2, band = bands.find((b) => mid >= b.magMin && mid < b.magMin + b.magSpan);
    all += stars;
    have += stars * (band ? overlap(d, reach, band.extent) : 1);
  }
  return have / all;
}

/** The same for the base catalogue alone, counted against the deep sky: [light-years from the Sun, share]. */
const BASE: [number, number][] = [[0, 1], [200, 0.95], [300, 0.88], [500, 0.7], [1000, 0.37], [2000, 0.1], [4000, 0]];
export function baseCoverage(d: number): number {
  for (let i = 1; i < BASE.length; i++) if (d < BASE[i][0]) { const [a, p] = BASE[i - 1], [b, q] = BASE[i]; return p + ((q - p) * (d - a)) / (b - a); }
  return 0;
}
