/**
 * Share of the stars a naked eye would see that the catalogue holds, by distance from the Sun in light-years. Measured by
 * counting them at places all along the plane of the Milky Way, where the sky should hold about as many as at the Sun
 * (scripts/measure-edge.mjs). It falls before the data ends, because dust makes far stars look fainter than they are.
 */
export type Shares = [number, number][];
export const DEEP: Shares = [[0, 1], [200, 0.99], [400, 0.96], [700, 0.87], [1000, 0.78], [1500, 0.69], [2000, 0.61], [2500, 0.55], [3000, 0.48], [3300, 0.31], [3700, 0.2], [4500, 0.16], [6000, 0.12], [10000, 0.04]];
export const BASE: Shares = [[0, 1], [200, 0.96], [400, 0.86], [700, 0.66], [1000, 0.48], [1500, 0.3], [2000, 0.19], [2500, 0.14], [3000, 0.1], [3300, 0.09], [3700, 0.07], [4500, 0.05], [6000, 0.04], [10000, 0.02]];
/** Below this share the app warns that the star map is running out. */
export const THIN = 0.6;

export function shareAt(table: Shares, d: number): number {
  for (let i = 1; i < table.length; i++) if (d < table[i][0]) {
    const [a, p] = table[i - 1], [b, q] = table[i];
    return p + ((q - p) * (d - a)) / (b - a);
  }
  return table[table.length - 1][1];
}
