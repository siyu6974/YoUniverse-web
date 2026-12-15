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

type V3 = [number, number, number];
const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

/**
 * Which of a picture's pins still hold, given the direction of each pinned star then and now. Stars that drift together
 * keep holding; one that has moved away from the rest by more than a fifth of the figure's size lets go. Returns indices.
 */
export function heldPins(then: V3[], now: V3[]): number[] {
  if (!then.length) return [];
  const shift = then.map((t, i) => [now[i][0] - t[0], now[i][1] - t[1], now[i][2] - t[2]]);
  const common = [0, 1, 2].map((k) => median(shift.map((s) => s[k])));
  const centre = [0, 1, 2].map((k) => then.reduce((sum, t) => sum + t[k], 0) / then.length);
  const size = Math.max(...then.map((t) => Math.hypot(t[0] - centre[0], t[1] - centre[1], t[2] - centre[2])));
  const out: number[] = [];
  shift.forEach((s, i) => { if (Math.hypot(s[0] - common[0], s[1] - common[1], s[2] - common[2]) <= size * 0.2) out.push(i); });
  return out;
}
