import { dot, normalize, sub, type Vec3 } from './math';

const MAX_STARS = 12;

/**
 * The shape of a figure as seen from `from`: every pairwise angle between its stars, as a share of their sum.
 * Dividing by the sum makes it independent of how large the figure looks, so flying straight away from a
 * figure (which only shrinks it) does not count as deforming it.
 */
export function shapeSignature(stars: Vec3[], from: Vec3): { shares: Float64Array; total: number } {
  const dirs = stars.slice(0, MAX_STARS).map((s) => normalize(sub(s, from)));
  const n = dirs.length, out = new Float64Array((n * (n - 1)) / 2);
  let k = 0, total = 0;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = Math.acos(Math.max(-1, Math.min(1, dot(dirs[i], dirs[j]))));
    out[k++] = a;
    total += a;
  }
  if (total > 0) for (let i = 0; i < out.length; i++) out[i] /= total;
  return { shares: out, total };
}

/** 0 when the figure looks as it was drawn, growing towards 1 as its proportions scramble. */
export function distortion(ref: { shares: Float64Array; total: number }, now: { shares: Float64Array; total: number }): number {
  // Two stars have no proportions to compare, so fall back to how much their separation changed.
  if (ref.shares.length < 2) return ref.total > 0 ? Math.min(1, Math.abs(now.total - ref.total) / ref.total) : 0;
  let d = 0;
  for (let i = 0; i < ref.shares.length; i++) d += Math.abs(ref.shares[i] - now.shares[i]);
  return d / 2;
}

// Measured on the 88 Western figures: the median distortion is 0.10 after flying 15 light-years, 0.17 after 30,
// 0.24 after 60, and it levels off near 0.3 once a figure is fully scrambled.
export const FADE_START = 0.12, FADE_END = 0.25;
/** Beyond this many light-years from where a figure was drawn it is removed whatever its shape. */
export const FAR_START = 200, FAR_END = 600;

const ramp = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return 1 - t * t * (3 - 2 * t);
};

/** Opacity of a figure: fully shown while recognisable, gone once it is too bent or the observer is too far. */
export function fadeFor(d: number, distLy = 0): number {
  return ramp(d, FADE_START, FADE_END) * ramp(distLy, FAR_START, FAR_END);
}

/** How strongly a figure's lines are drawn: faintly under its picture, so that the two do not compete, and fully where there is none. */
export const UNDER_ART = 0.3;
export const lineStrength = (fade: number, art: number): number => fade * (1 - (1 - UNDER_ART) * (fade > 0 ? Math.min(1, art / fade) : 0));
