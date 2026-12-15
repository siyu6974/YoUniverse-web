import { apparentMagnitude, type Vec3 } from './math';

export const STAR_STRIDE = 20;

/** Unused slots hold a star too faint to be drawn or picked, and too far away for anyone to stand next to. */
export const EMPTY_MAG = 99;
export function clearSlot(f32: Float32Array, i: number) { f32.fill(1e8, i * 5, i * 5 + 3); f32[i * 5 + 3] = EMPTY_MAG; }

export interface Catalog {
  /** Slots to draw and search: the base stars, then whatever the deep sky has loaded. */
  count: number;
  /** The base catalogue's own stars, always the first slots. */
  base: number;
  /** Raw interleaved buffer uploaded to the GPU as is. */
  buffer: ArrayBuffer;
  /** x, y, z, absMag, packedColour per star (5 floats per star view over the same buffer). */
  f32: Float32Array;
  ids: Uint32Array;
  hips: Uint32Array;
  names: Record<number, [string, string, string]>;
  indexOfId: Map<number, number>;
}

/** Reads a response body, reporting each chunk's size as it arrives. */
export async function readWithProgress(res: Response, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!res.body) { const buf = await res.arrayBuffer(); onBytes(buf.byteLength); return buf; }
  const reader = res.body.getReader(), chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); size += value.byteLength; onBytes(value.byteLength);
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.byteLength; }
  return out.buffer;
}

/** `onProgress` gets the share of the catalogue downloaded so far, from 0 to 1. `room` is how many slots to keep free for the deep sky. */
export async function loadCatalog(base = 'data/', onProgress: (share: number) => void = () => {}, room = 0): Promise<Catalog> {
  // All three requests start together. The small names file is read first because it says how many stars
  // there are, and so how many bytes to expect from the other two.
  const pending = ['names.json', 'stars.bin', 'meta.bin'].map((f) => fetch(base + f));
  pending.forEach((p) => p.catch(() => {})); // a failure is reported by the awaits below, not as an unhandled rejection
  const namesRes = await pending[0];
  if (!namesRes.ok) throw new Error(`HTTP ${namesRes.status}`);
  const names = await namesRes.json();
  const total = names.count * (STAR_STRIDE + 8);
  let got = 0;
  const count = (n: number) => { got += n; onProgress(Math.min(1, got / total)); };
  const [starsBuf, metaBuf] = await Promise.all([pending[1], pending[2]].map(async (p) => readWithProgress(await p, count)));
  return makeCatalog(starsBuf, metaBuf, names.names, room);
}

export function makeCatalog(stars: ArrayBuffer, metaBuf: ArrayBuffer, names: Record<number, [string, string, string]>, room = 0): Catalog {
  const base = stars.byteLength / STAR_STRIDE, buffer = room ? new ArrayBuffer((base + room) * STAR_STRIDE) : stars;
  const f32 = new Float32Array(buffer);
  if (room) {
    f32.set(new Float32Array(stars));
    for (let i = base; i < base + room; i++) clearSlot(f32, i);
  }
  const meta = new Uint32Array(metaBuf);
  const ids = new Uint32Array(base + room), hips = new Uint32Array(base);
  const indexOfId = new Map<number, number>();
  for (let i = 0; i < base; i++) {
    ids[i] = meta[i * 2];
    hips[i] = meta[i * 2 + 1];
    indexOfId.set(ids[i], i);
  }
  return { count: base, base, buffer, f32, ids, hips, names, indexOfId };
}

export function starPos(cat: Catalog, i: number): Vec3 {
  const o = i * 5;
  return [cat.f32[o], cat.f32[o + 1], cat.f32[o + 2]];
}

export function starAbsMag(cat: Catalog, i: number): number {
  return cat.f32[i * 5 + 3];
}

/**
 * The catalogue packs designations from fixed-width columns: "58Alp Ori", "Mu 1Sco", "12Alp2CVn".
 * This spaces them as they are read: number, letter with its index, constellation.
 */
export function designation(raw: string): string {
  const m = raw.match(/^(\d*)\s*([A-Za-z]*?)\s*(\d?)\s*([A-Z][A-Za-z]{2})$/);
  return m ? [m[1], m[2] + m[3], m[4]].filter(Boolean).join(' ') : raw;
}

export function starName(cat: Catalog, i: number): string {
  const n = cat.names[i];
  if (n?.[0]) return n[0];
  if (n?.[1]) return designation(n[1]);
  if (cat.hips[i]) return `HIP ${cat.hips[i]}`;
  return i < cat.base ? `HYG ${cat.ids[i]}` : `Unnamed star ${cat.ids[i]}`;
}

export interface PickResult { index: number; angle: number; mag: number; }

/** Stretches of slots to search, as [from, to) pairs. Left out, the base catalogue is searched. */
export type Ranges = Iterable<readonly [number, number]>;

/**
 * Finds the star nearest to a view ray. Runs only on click or hover, never per frame for rendering.
 * `ray` is a unit vector in world space, `maxAngle` the search radius in radians.
 */
export function pickStar(cat: Catalog, obs: Vec3, ray: Vec3, maxAngle: number, limitMag: number, ranges: Ranges = [[0, cat.base]]): PickResult | null {
  const f = cat.f32;
  const cosMax = Math.cos(maxAngle), cos2 = cosMax * cosMax;
  const ox = obs[0], oy = obs[1], oz = obs[2], rx = ray[0], ry = ray[1], rz = ray[2];
  let best: PickResult | null = null, bestScore = Infinity;
  for (const [from, to] of ranges) for (let i = from, o = from * 5; i < to; i++, o += 5) {
    const x = f[o] - ox, y = f[o + 1] - oy, z = f[o + 2] - oz;
    const d = x * rx + y * ry + z * rz;
    if (d <= 0) continue;
    const d2 = x * x + y * y + z * z;
    if (d * d < cos2 * d2) continue;
    const dist = Math.sqrt(d2);
    const mag = apparentMagnitude(f[o + 3], dist);
    if (mag > limitMag) continue;
    const angle = Math.acos(Math.min(1, d / dist));
    // Prefer the closest to the ray, with a pull towards brighter stars.
    const score = angle / maxAngle + Math.max(0, mag + 1.5) * 0.09;
    if (score < bestScore) { bestScore = score; best = { index: i, angle, mag }; }
  }
  return best;
}

/** Nearest star to a position (used for the location readout). */
export function nearestStar(cat: Catalog, p: Vec3, ranges: Ranges = [[0, cat.base]]): { index: number; dist: number } {
  const f = cat.f32;
  let bi = 0, bd = Infinity;
  for (const [from, to] of ranges) for (let i = from, o = from * 5; i < to; i++, o += 5) {
    const x = f[o] - p[0], y = f[o + 1] - p[1], z = f[o + 2] - p[2];
    const d2 = x * x + y * y + z * z;
    if (d2 < bd && f[o + 3] < EMPTY_MAG) { bd = d2; bi = i; }
  }
  return { index: bi, dist: Math.sqrt(bd) };
}
