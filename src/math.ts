export type Vec3 = [number, number, number];

export const LY_PER_10PC = 32.6156;

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const normalize = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Apparent magnitude of a star of absolute magnitude `absMag` seen from `distLy` light-years. */
export function apparentMagnitude(absMag: number, distLy: number): number {
  return absMag + 5 * Math.log10(Math.max(distLy, 1e-6) / LY_PER_10PC);
}

/** Faintest magnitude shown for a vertical field of view, in degrees. Narrower views reach deeper, like binoculars. */
export function limitingMagnitude(fovDeg: number): number {
  return 6.3 + 3.2 * Math.log10(60 / fovDeg);
}

/** Celestial north: "up" for anyone who has no other idea of it. */
export const NORTH: Vec3 = [0, 0, 1];

/** Right-handed axes of a sky whose up is `up`. For celestial north these are the catalogue's own axes. */
function skyAxes(up: Vec3): [Vec3, Vec3, Vec3] {
  const z = normalize(up), ref: Vec3 = Math.abs(z[0]) > 0.98 ? [0, 1, 0] : [1, 0, 0], k = dot(ref, z);
  const x = normalize(sub(ref, scale(z, k)));
  return [x, cross(z, x), z];
}

/**
 * Camera basis for a yaw/pitch look direction in a sky whose up is `up`, with the head tilted by `roll` radians.
 * Rows of the world-to-view rotation.
 */
export function cameraBasis(yaw: number, pitch: number, up: Vec3 = NORTH, roll = 0) {
  const [x, y, z] = skyAxes(up);
  const world = (a: number, b: number, c: number) => add(add(scale(x, a), scale(y, b)), scale(z, c));
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
  const forward = world(cp * cy, cp * sy, sp), side = world(sy, -cy, 0), top = cross(side, forward);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  return { forward, right: add(scale(side, cr), scale(top, sr)), up: sub(scale(top, cr), scale(side, sr)) };
}

export function yawPitchOf(dir: Vec3, up: Vec3 = NORTH): { yaw: number; pitch: number } {
  const d = normalize(dir), [x, y, z] = skyAxes(up);
  return { yaw: Math.atan2(dot(d, y), dot(d, x)), pitch: Math.asin(Math.max(-1, Math.min(1, dot(d, z)))) };
}

/** The head tilt that shows, in a sky with up `to`, the same picture as looking along `forward` with `top` towards the top of the screen. */
export function rollTo(forward: Vec3, top: Vec3, to: Vec3): number {
  const { yaw, pitch } = yawPitchOf(forward, to), b = cameraBasis(yaw, pitch, to);
  return Math.atan2(-dot(top, b.right), dot(top, b.up));
}

/** Splits a float64 position into a float32 part and the remainder, so shaders keep precision far from the origin. */
export function splitHiLo(p: Vec3): { hi: Vec3; lo: Vec3 } {
  const hi: Vec3 = [Math.fround(p[0]), Math.fround(p[1]), Math.fround(p[2])];
  return { hi, lo: [p[0] - hi[0], p[1] - hi[1], p[2] - hi[2]] };
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One decimal, without the "-0.0" that toFixed gives for small negative values. */
export function fmtMag(m: number): string {
  const s = m.toFixed(1);
  return s === '-0.0' ? '0.0' : s;
}
