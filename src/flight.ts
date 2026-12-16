import { add, len, scale, sub, type Vec3 } from './math';

/** Seconds to cover about two thirds of the way to a new speed, when speeding up and when letting go. */
const PUSH = 0.8, COAST = 0.8;

/**
 * Moves the velocity towards `target`, the speed and direction the controls ask for: the set speed is reached in about three
 * seconds, and left as gently. `top` is the set speed, which tells when the rest is too slow to notice.
 */
export function stepVelocity(vel: Vec3, target: Vec3, top: number, dt: number): Vec3 {
  const pushing = len(target) > 0;
  const next = add(vel, scale(sub(target, vel), 1 - Math.exp(-dt / (pushing ? PUSH : COAST))));
  // Come to a true stop instead of creeping forever.
  return !pushing && len(next) < top * 0.005 ? [0, 0, 0] : next;
}

/**
 * The share of light speed used for the colour of the sky at a flight speed in light-years per second.
 * Flight here is far faster than light, so this is a picture, not physics: nothing at 1 ly/s, rising with each
 * tenfold step in speed, and never reaching 1.
 */
export const shiftAt = (lyPerSecond: number) => (lyPerSecond <= 1 ? 0 : Math.min(0.85, 0.28 * Math.log10(lyPerSecond)));
