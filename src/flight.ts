import { add, dot, len, normalize, scale, sub, type Vec3 } from './math';

/** How the craft answers the controls. `glide` stops when you let go; `ship` keeps coasting and slows gently. */
export type FlightFeel = 'glide' | 'ship';

const FEEL = {
  glide: { push: 0.22, coast: 0.3 },
  ship: { push: 0.7, coast: 2.4 },
} as const;

/**
 * Moves the velocity towards `target` (the speed and direction the controls ask for).
 * The time constants are how long it takes to cover about two thirds of the difference.
 */
export function stepVelocity(vel: Vec3, target: Vec3, feel: FlightFeel, dt: number): Vec3 {
  const thrusting = len(target) > 0;
  const tau = thrusting ? FEEL[feel].push : FEEL[feel].coast;
  const next = add(vel, scale(sub(target, vel), 1 - Math.exp(-dt / tau)));
  // Come to a true stop instead of creeping forever.
  return !thrusting && len(next) < 1e-4 ? [0, 0, 0] : next;
}

/**
 * The share of light speed used for the look of the sky at a flight speed in light-years per second.
 * Real flight at these speeds is far beyond light, so this is a picture, not physics: nothing below
 * 2 ly/s, rising with each tenfold step in speed, and never reaching 1.
 */
export function betaForSpeed(lyPerSecond: number): number {
  if (lyPerSecond <= 2) return 0;
  return Math.min(0.9, 0.28 * Math.log10(lyPerSecond / 2));
}

/** Where a star in direction `n` appears to an observer moving along `velDir` at `beta` of light speed. */
export function aberrate(n: Vec3, velDir: Vec3, beta: number): Vec3 {
  if (beta === 0) return n; // a negative beta undoes the shift: from where a star appears to where it is
  const p = dot(n, velDir), g = Math.sqrt(1 - beta * beta);
  return normalize(add(scale(velDir, p + beta), scale(sub(n, scale(velDir, p)), g)));
}

/** Doppler factor for a star in direction `n` (as it is, not as it appears): above 1 is blue-shifted, below 1 red-shifted. */
export function doppler(n: Vec3, velDir: Vec3, beta: number): number {
  return (1 + beta * dot(n, velDir)) / Math.sqrt(1 - beta * beta);
}
