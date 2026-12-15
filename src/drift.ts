import { STAR_STRIDE } from './catalog';

/** Furthest the clock can be moved either way. Straight-line motion is a fair picture over this span. */
export const MAX_YEARS = 100000;

/**
 * Moves every star to where it is `years` from now (negative for the past), in a straight line at its present velocity.
 * `home` holds today's positions and `vel` light-years per year, three numbers per star; `out` is the catalogue's star data.
 */
export function driftStars(out: Float32Array, home: Float32Array, vel: Float32Array, years: number) {
  const step = STAR_STRIDE / 4;
  for (let i = 0, o = 0, n = home.length; i < n; i += 3, o += step) {
    out[o] = home[i] + vel[i] * years;
    out[o + 1] = home[i + 1] + vel[i + 1] * years;
    out[o + 2] = home[i + 2] + vel[i + 2] * years;
  }
}

/** "Now", "12,000 years from now" or "3,500 years ago". */
export function yearsLabel(years: number): string {
  if (!years) return 'Now';
  return `${Math.abs(years).toLocaleString('en-US')} years ${years > 0 ? 'from now' : 'ago'}`;
}
