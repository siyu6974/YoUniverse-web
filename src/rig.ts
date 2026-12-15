// Artwork rig. A picture is placed with three anchor stars; every other star of the figure then becomes a pin
// at the spot of the picture it sat on when seen from where the figure was drawn. As the observer travels,
// each part of the picture follows its nearest pins, so the drawing bends with the figure.
// The vertex shader in renderer.ts does the same arithmetic as warpDir below.
import { normalize, type Vec3 } from './math';

export const MAX_PINS = 24;
/** A pin holds fully while its star is within RELEASE_START radians of its spot and lets go by RELEASE_END. */
export const RELEASE_START = 0.12, RELEASE_END = 0.3;
type UV = [number, number];

/** Barycentric weights of image point uv with respect to three anchor image points, or null when they are collinear. */
export function baryOf(uv: UV, a: [UV, UV, UV]): Vec3 | null {
  const [[u0, v0], [u1, v1], [u2, v2]] = a;
  const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
  if (Math.abs(det) < 1e-6) return null;
  const w1 = ((uv[0] - u0) * (v2 - v0) - (u2 - u0) * (uv[1] - v0)) / det;
  const w2 = ((u1 - u0) * (uv[1] - v0) - (uv[0] - u0) * (v1 - v0)) / det;
  return [1 - w1 - w2, w1, w2];
}

/** Direction the plain three-anchor placement gives for an image point. */
export function affineDir(uv: UV, anchorUv: [UV, UV, UV], anchorDir: [Vec3, Vec3, Vec3]): Vec3 {
  const w = baryOf(uv, anchorUv)!;
  return normalize([0, 1, 2].map((i) => w[0] * anchorDir[0][i] + w[1] * anchorDir[1][i] + w[2] * anchorDir[2][i]) as Vec3);
}

/** Where on the picture a star sits, given the anchors as seen from the same place. Null when it cannot be placed. */
export function pinUv(dir: Vec3, anchorUv: [UV, UV, UV], anchorDir: [Vec3, Vec3, Vec3]): UV | null {
  // Solve dir = a*s0 + b*s1 + c*s2, then scale so the weights sum to one.
  const [s0, s1, s2] = anchorDir;
  const cr = (p: Vec3, q: Vec3): Vec3 => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const dt = (p: Vec3, q: Vec3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const det = dt(s0, cr(s1, s2));
  if (Math.abs(det) < 1e-9) return null;
  const a = dt(dir, cr(s1, s2)) / det, b = dt(s0, cr(dir, s2)) / det, c = dt(s0, cr(s1, dir)) / det;
  const sum = a + b + c;
  if (sum < 0.05) return null; // on the far side of the sky from the picture
  const w = [a / sum, b / sum, c / sum];
  const uv: UV = [0, 1].map((i) => w[0] * anchorUv[0][i] + w[1] * anchorUv[1][i] + w[2] * anchorUv[2][i]) as UV;
  return Math.abs(uv[0] - 0.5) > 2 || Math.abs(uv[1] - 0.5) > 2 ? null : uv;
}

/** A pin: a star of the figure, its spot on the picture, and how long the placement vector was at that spot at home. */
export interface Pin { uv: UV; dir: Vec3; scale?: number; }

/** Length of the unnormalised three-anchor placement vector at an image point; lets the base fit be exact at home. */
export function homeScale(uv: UV, anchorUv: [UV, UV, UV], anchorDir: [Vec3, Vec3, Vec3]): number {
  const w = baryOf(uv, anchorUv)!;
  return Math.hypot(...[0, 1, 2].map((i) => w[0] * anchorDir[0][i] + w[1] * anchorDir[1][i] + w[2] * anchorDir[2][i]));
}

const hold = (pull: number) => {
  const t = Math.min(1, Math.max(0, (pull - RELEASE_START) / (RELEASE_END - RELEASE_START)));
  return 1 - t * t * (3 - 2 * t);
};

/**
 * Best overall placement of the picture for where the pins are now: a 3x3 matrix B (column-major: the u column,
 * the v column, the constant column) so that an image point sits in direction normalize(B * (u, v, 1)).
 * It is a least-squares fit over all pins that repeatedly discounts stars which have run far from the rest, so one
 * near neighbour of the observer cannot drag the whole picture. Null when too few pins agree.
 */
export function fitBase(pins: Pin[]): number[] | null {
  const w = pins.map(() => 1);
  let B: number[] | null = null;
  for (const loosen of [3, 2, 1.4, 1, 1]) {
    // Normal equations: B = R * inverse(M), M = sum w p p^T, R = sum w t p^T, with p = (u, v, 1).
    const M = [0, 0, 0, 0, 0, 0, 0, 0, 0], R = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    let total = 0;
    pins.forEach((pin, k) => {
      const p = [pin.uv[0], pin.uv[1], 1], sc = pin.scale ?? 1;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        M[r * 3 + c] += w[k] * p[r] * p[c];
        R[r * 3 + c] += w[k] * pin.dir[r] * sc * p[c];
      }
      total += w[k];
    });
    if (total < 2.5) return B;
    const [a, b, c, d, e, f, g, h, i] = M;
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    if (Math.abs(det) < 1e-9 * total * total * total) return B;
    const inv = [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((x) => x / det);
    const rows: number[] = [];
    for (let r = 0; r < 3; r++) for (let cc = 0; cc < 3; cc++) rows.push(R[r * 3] * inv[cc] + R[r * 3 + 1] * inv[3 + cc] + R[r * 3 + 2] * inv[6 + cc]);
    B = [rows[0], rows[3], rows[6], rows[1], rows[4], rows[7], rows[2], rows[5], rows[8]];
    pins.forEach((pin, k) => { w[k] = hold(pullOf(pin, B!) / loosen); });
  }
  return B;
}

function baseDir(uv: UV, B: number[]): Vec3 {
  return normalize([0, 1, 2].map((r) => B[r] * uv[0] + B[3 + r] * uv[1] + B[6 + r]) as Vec3);
}
function pullOf(pin: Pin, B: number[]): number {
  const b = baseDir(pin.uv, B);
  return Math.hypot(pin.dir[0] - b[0], pin.dir[1] - b[1], pin.dir[2] - b[2]);
}

/** Direction of an image point: the base placement, then every pin pulls its neighbourhood to where its star is now. */
export function warpDir(uv: UV, B: number[], pins: Pin[]): Vec3 {
  const base = baseDir(uv, B);
  let sw = 0;
  const off: Vec3 = [0, 0, 0];
  for (const p of pins) {
    const du = uv[0] - p.uv[0], dv = uv[1] - p.uv[1];
    const w = 1 / (du * du + dv * dv + 1e-5);
    const b = baseDir(p.uv, B);
    const pull: Vec3 = [p.dir[0] - b[0], p.dir[1] - b[1], p.dir[2] - b[2]];
    // A star that has run far from its spot (a near neighbour of the observer) lets go instead of tearing the picture.
    const h = hold(Math.hypot(...pull));
    for (let i = 0; i < 3; i++) off[i] += w * h * pull[i];
    sw += w;
  }
  if (sw === 0) return base;
  return normalize([base[0] + off[0] / sw, base[1] + off[1] / sw, base[2] + off[2] / sw]);
}

export interface FigureLayout { points: UV[]; anchors: [number, number, number]; }

/**
 * Lays a figure's stars out on the unit square as seen from one place, with `skyUp` up, the same way round as on screen.
 * The figure fills the middle `fit` of the square so a drawing has room around it. Also picks the three stars that
 * span the largest triangle as anchors. Null when the stars are too few or all in one line.
 */
export function figureLayout(dirs: Vec3[], fit = 0.62, skyUp: Vec3 = [0, 0, 1]): FigureLayout | null {
  if (dirs.length < 3) return null;
  const dt = (p: Vec3, q: Vec3) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const centre = normalize(dirs.reduce((s, d) => [s[0] + d[0], s[1] + d[1], s[2] + d[2]] as Vec3, [0, 0, 0] as Vec3));
  let up = skyUp;
  if (Math.abs(dt(up, centre)) > 0.98) up = Math.abs(centre[0]) > 0.98 ? [0, 0, 1] : [1, 0, 0];
  const k = dt(up, centre);
  const north = normalize([up[0] - k * centre[0], up[1] - k * centre[1], up[2] - k * centre[2]]);
  const right: Vec3 = [centre[1] * north[2] - centre[2] * north[1], centre[2] * north[0] - centre[0] * north[2], centre[0] * north[1] - centre[1] * north[0]];
  if (dirs.some((d) => dt(d, centre) < 0.2)) return null; // too spread out to draw on one flat picture
  const flat = dirs.map((d) => [dt(d, right) / dt(d, centre), dt(d, north) / dt(d, centre)]);
  const xs = flat.map((p) => p[0]), ys = flat.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-9);
  const points = flat.map((p) => [0.5 + ((p[0] - cx) / span) * fit, 0.5 - ((p[1] - cy) / span) * fit] as UV);
  let best: [number, number, number] = [0, 1, 2], area = -1;
  for (let a = 0; a < points.length; a++) for (let b = a + 1; b < points.length; b++) for (let c = b + 1; c < points.length; c++) {
    const s = Math.abs((points[b][0] - points[a][0]) * (points[c][1] - points[a][1]) - (points[c][0] - points[a][0]) * (points[b][1] - points[a][1]));
    if (s > area) { area = s; best = [a, b, c]; }
  }
  return area < 0.004 ? null : { points, anchors: best };
}
