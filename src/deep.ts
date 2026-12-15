import { clearSlot, type Catalog } from './catalog';
import type { Vec3 } from './math';

/**
 * The deep sky: millions of Gaia stars kept on the server in cubes, of which only those holding stars that can be seen
 * from where the visitor is are loaded, into free slots behind the base catalogue. See scripts/build-deep-sky.mjs for the files.
 */
export interface DeepBand {
  file: string; stars: number;
  /** How far the band's brightest star can be seen, in light-years. */
  reach: number;
  /** The band is complete out to this distance from the Sun, in light-years. */
  extent: number;
  /** Cubes along each axis. */
  cells: number;
  magMin: number; magSpan: number;
}
export interface DeepIndex { first: number; total: number; velStep: number; bands: DeepBand[]; colours: [number, number, number][] }

export const RECORD = 11;
/** Slots are handed out in pages of this many stars, so cubes of any size fit without gaps piling up. */
export const PAGE = 64;
/** Parts of a file closer together than this are fetched as one. */
const GAP = 48 * 1024, MAX_SPAN = 1024 * 1024, PARALLEL = 6;

/** Cubes in the order they are stored: Morton order, keeping those that touch the sphere the band covers. */
export function cubesOf(n: number): Uint8Array {
  const out: number[] = [], bits = Math.log2(n), half = n / 2;
  const near = (v: number) => (v >= half ? v - half : half - v - 1) / half;
  for (let m = 0; m < n ** 3; m++) {
    let x = 0, y = 0, z = 0;
    for (let b = 0; b < bits; b++) { x |= ((m >> (3 * b)) & 1) << b; y |= ((m >> (3 * b + 1)) & 1) << b; z |= ((m >> (3 * b + 2)) & 1) << b; }
    if (n === 1 || near(x) ** 2 + near(y) ** 2 + near(z) ** 2 <= 1) out.push(x, y, z);
  }
  return Uint8Array.from(out);
}

interface Band extends DeepBand {
  /** Id of the band's first star, less the catalogue's first id. */
  start: number;
  size: number;
  cubes: Uint8Array;
  /** Place of each cube in the file, by x, y, z; -1 outside. */
  rank: Int32Array;
  /** Stars stored before each cube, and the total at the end. */
  before: Uint32Array;
}
interface Tile { band: number; cube: number; n: number; corner: Vec3; pages: number[]; bytes: Uint8Array | null }

/** Reads bytes [from, to) of a file. Throws when the server would send the whole file instead. */
export type ReadPart = (file: string, from: number, to: number, signal: AbortSignal) => Promise<Uint8Array>;

export const readPart = (base: string): ReadPart => async (file, from, to, signal) => {
  const res = await fetch(base + file, { headers: { range: `bytes=${from}-${to - 1}` }, signal });
  if (res.status !== 206) { res.body?.cancel().catch(() => {}); throw new Error(`HTTP ${res.status}`); }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length !== to - from) throw new Error('short answer');
  return bytes;
};

export class DeepSky {
  readonly bands: Band[];
  private tiles = new Map<number, Tile>();
  private free: number[] = [];
  private wanted: Set<number> = new Set();
  private holds = new Map<string, Set<number>>();
  private loading = new Map<number, { done: Promise<void>; abort: AbortController; keys: number[] }>();
  private years = 0;
  private centre: Vec3 = [0, 0, 0];

  constructor(private cat: Catalog, private index: DeepIndex, counts: Uint16Array, private read: ReadPart,
    /** Called with the slots whose stars changed. */
    private changed: (ranges: [number, number][]) => void) {
    let at = 0, start = 0;
    this.bands = index.bands.map((b) => {
      const n = b.cells, cubes = cubesOf(n), many = cubes.length / 3, rank = new Int32Array(n ** 3).fill(-1), before = new Uint32Array(many + 1);
      for (let i = 0; i < many; i++) {
        rank[(cubes[i * 3] * n + cubes[i * 3 + 1]) * n + cubes[i * 3 + 2]] = i;
        before[i + 1] = before[i] + counts[at + i];
      }
      at += many;
      if (before[many] !== b.stars) throw new Error(`${b.file}: counts do not add up`);
      const band = { ...b, start, size: (2 * b.extent) / n, cubes, rank, before };
      start += b.stars;
      return band;
    });
    for (let p = Math.floor((cat.ids.length - cat.base) / PAGE) - 1; p >= 0; p--) this.free.push(p);
  }

  static async load(cat: Catalog, base: string, changed: (ranges: [number, number][]) => void): Promise<DeepSky> {
    const [index, counts] = await Promise.all(['index.json', 'counts.z'].map(async (f) => {
      const res = await fetch(base + f);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return f === 'index.json' ? res.json() : new Response(res.body!.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream)).arrayBuffer();
    }));
    return new DeepSky(cat, index as DeepIndex, new Uint16Array(counts as ArrayBuffer), readPart(base), changed);
  }

  /** Stars loaded at the moment. */
  get loaded() { let n = 0; for (const t of this.tiles.values()) if (t.bytes) n += t.n; return n; }
  get total() { return this.index.total; }
  get busy() { return this.loading.size > 0; }

  knows(id: number) { const r = id - this.index.first; return Number.isInteger(r) && r >= 0 && r < this.index.total; }

  private key(band: number, cube: number) { return band * 0x100000 + cube; }

  /** The cube holding a star, and its place in that cube. */
  private locate(id: number): { key: number; nth: number } | null {
    if (!this.knows(id)) return null;
    const r = id - this.index.first;
    let b = this.bands.length - 1;
    while (this.bands[b].start > r) b--;
    const before = this.bands[b].before, q = r - this.bands[b].start;
    let lo = 0, hi = before.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (before[mid] <= q) lo = mid; else hi = mid; }
    return { key: this.key(b, lo), nth: q - before[lo] };
  }

  /** The slot of a star, or -1 while it is not loaded. */
  indexOf(id: number): number {
    const l = this.locate(id), t = l && this.tiles.get(l.key);
    return t && t.bytes ? this.cat.base + t.pages[Math.floor(l.nth / PAGE)] * PAGE + (l.nth % PAGE) : -1;
  }

  /** Where the star in a slot is today, whatever the clock says. */
  home(slot: number): Vec3 {
    const l = this.locate(this.cat.ids[slot]), t = l && this.tiles.get(l.key);
    if (!l || !t?.bytes) return [0, 0, 0];
    const v = new DataView(t.bytes.buffer, t.bytes.byteOffset + l.nth * RECORD), size = this.bands[t.band].size;
    return [0, 2, 4].map((o, k) => t.corner[k] + ((v.getUint16(o, true) + 0.5) / 65536) * size) as Vec3;
  }

  /** Keeps the cubes of these stars loaded under a name, until the same name is given other stars. Resolves when they are in. */
  async hold(name: string, ids: Iterable<number>): Promise<void> {
    const keys = new Set<number>();
    for (const id of ids) { const l = this.locate(id); if (l) keys.add(l.key); }
    this.holds.set(name, keys);
    this.fetchMissing();
    await Promise.all([...keys].map((k) => this.loading.get(k)?.done));
  }

  /** Loads what can be seen from `pos`, nearest first if there is no room for all of it. */
  see(pos: Vec3) {
    this.centre = pos;
    const found: { key: number; n: number; rank: number }[] = [];
    this.bands.forEach((b, bi) => {
      const lo = pos.map((v) => Math.max(0, Math.floor((v - b.reach + b.extent) / b.size))), hi = pos.map((v) => Math.min(b.cells - 1, Math.floor((v + b.reach + b.extent) / b.size)));
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        const cube = b.rank[(x * b.cells + y) * b.cells + z];
        if (cube < 0) continue;
        const n = b.before[cube + 1] - b.before[cube];
        if (!n) continue;
        let d2 = 0;
        [x, y, z].forEach((c, k) => { const a = c * b.size - b.extent, off = Math.max(a - pos[k], 0, pos[k] - a - b.size); d2 += off * off; });
        if (d2 < b.reach * b.reach) found.push({ key: this.key(bi, cube), n, rank: Math.sqrt(d2) / b.reach });
      }
    });
    found.sort((a, b) => a.rank - b.rank);
    let room = Math.floor((this.cat.ids.length - this.cat.base) / PAGE);
    for (const k of this.held()) room -= Math.ceil(this.sizeOf(k) / PAGE);
    this.wanted = new Set();
    for (const f of found) { room -= Math.ceil(f.n / PAGE); if (room < 0) break; this.wanted.add(f.key); }
    // What is on its way but no longer wanted is called off.
    for (const job of new Set(this.loading.values())) if (!job.keys.some((k) => this.wanted.has(k) || this.isHeld(k))) {
      job.abort.abort();
      for (const k of job.keys) this.loading.delete(k); // so they can be asked for again at once
    }
    this.fetchMissing();
  }

  private sizeOf(key: number) { const b = this.bands[Math.floor(key / 0x100000)], c = key % 0x100000; return b.before[c + 1] - b.before[c]; }
  private held() { const all = new Set<number>(); for (const s of this.holds.values()) for (const k of s) all.add(k); return all; }
  private isHeld(key: number) { for (const s of this.holds.values()) if (s.has(key)) return true; return false; }

  private queue: (() => void)[] = [];
  private running = 0;
  private async turn() { if (this.running >= PARALLEL) await new Promise<void>((go) => this.queue.push(go)); else this.running++; }
  private next() { const go = this.queue.shift(); if (go) go(); else this.running--; }

  private fetchMissing() {
    const missing = [...new Set([...this.held(), ...this.wanted])].filter((k) => !this.tiles.has(k) && !this.loading.has(k)).sort((a, b) => a - b);
    // Neighbours in the file travel together.
    for (let i = 0; i < missing.length;) {
      const bi = Math.floor(missing[i] / 0x100000), b = this.bands[bi], keys: number[] = [], from = b.before[missing[i] % 0x100000] * RECORD;
      let to = from;
      for (; i < missing.length && Math.floor(missing[i] / 0x100000) === bi; i++) {
        const c = missing[i] % 0x100000, a = b.before[c] * RECORD, z = b.before[c + 1] * RECORD;
        if (keys.length && (a - to > GAP || z - from > MAX_SPAN)) break;
        keys.push(missing[i]); to = z;
      }
      const abort = new AbortController();
      const done = (async () => {
        await this.turn();
        try {
          if (abort.signal.aborted) return;
          const bytes = await this.read(b.file, from, to, abort.signal);
          this.store(keys, (k) => bytes.slice(b.before[k % 0x100000] * RECORD - from, b.before[(k % 0x100000) + 1] * RECORD - from));
        } catch { /* stays missing; asked for again the next time the visitor moves */ }
        finally { this.next(); for (const k of keys) if (this.loading.get(k)?.abort === abort) this.loading.delete(k); }
      })();
      const job = { done, abort, keys };
      for (const k of keys) this.loading.set(k, job);
    }
  }

  private store(keys: number[], bytesOf: (key: number) => Uint8Array) {
    const touched: [number, number][] = [];
    for (const key of keys) {
      if (this.tiles.has(key) || !(this.wanted.has(key) || this.isHeld(key))) continue;
      const n = this.sizeOf(key), need = Math.ceil(n / PAGE);
      if (this.free.length < need) this.evict(need, touched);
      if (this.free.length < need) continue;
      const band = Math.floor(key / 0x100000), b = this.bands[band], cube = key % 0x100000;
      const corner = [0, 1, 2].map((k) => b.cubes[cube * 3 + k] * b.size - b.extent) as Vec3;
      const tile: Tile = { band, cube, n, corner, pages: this.free.splice(-need).reverse(), bytes: bytesOf(key) };
      this.tiles.set(key, tile);
      this.place(tile);
      for (const p of tile.pages) touched.push([p, p + 1]);
    }
    this.report(touched);
  }

  /** Frees pages by dropping cubes nobody asked for, the ones furthest from view first. */
  private evict(need: number, touched: [number, number][]) {
    const far = (t: Tile) => Math.hypot(...t.corner.map((c, k) => c + this.bands[t.band].size / 2 - this.centre[k])) / this.bands[t.band].reach;
    const idle = [...this.tiles].filter(([k]) => !this.wanted.has(k) && !this.isHeld(k)).sort((a, b) => far(b[1]) - far(a[1]));
    const { f32, ids, base } = this.cat;
    for (const [key, t] of idle) {
      // More than asked for, so that the next few cubes do not have to look again.
      if (this.free.length >= need + 64) break;
      for (const p of t.pages) {
        const s = base + p * PAGE;
        for (let i = s; i < s + PAGE; i++) { clearSlot(f32, i); ids[i] = 0; }
        this.free.push(p); touched.push([p, p + 1]);
      }
      this.tiles.delete(key);
    }
  }

  /** Unpacks a cube into its slots, with every star where the clock puts it. */
  private place(t: Tile) {
    const b = this.bands[t.band], { f32, ids, buffer, base } = this.cat, u8 = new Uint8Array(buffer), { colours, velStep, first } = this.index;
    const v = new DataView(t.bytes!.buffer, t.bytes!.byteOffset), id = first + b.start + b.before[t.cube], step = b.size / 65536, drift = velStep * this.years;
    for (let i = 0, o = 0; i < t.pages.length * PAGE; i++, o += RECORD) {
      const s = base + t.pages[Math.floor(i / PAGE)] * PAGE + (i % PAGE), q = s * 5;
      if (i >= t.n) { clearSlot(f32, s); ids[s] = 0; continue; }
      for (let k = 0; k < 3; k++) f32[q + k] = t.corner[k] + (v.getUint16(o + 2 * k, true) + 0.5) * step + v.getInt8(o + 6 + k) * drift;
      f32[q + 3] = b.magMin + ((v.getUint8(o + 9) + 0.5) / 256) * b.magSpan;
      const c = colours[v.getUint8(o + 10)];
      u8[q * 4 + 16] = c[0]; u8[q * 4 + 17] = c[1]; u8[q * 4 + 18] = c[2];
      ids[s] = id + i;
    }
  }

  /** Tells the renderer which slots changed, joining neighbouring pages, and how far the used slots now run. */
  private report(pages: [number, number][]) {
    if (!pages.length) return;
    const { base } = this.cat;
    let top = 0;
    for (const t of this.tiles.values()) for (const p of t.pages) if (p >= top) top = p + 1;
    this.cat.count = base + top * PAGE;
    pages.sort((a, b) => a[0] - b[0]);
    const out: [number, number][] = [];
    for (const [a, b] of pages) { const last = out[out.length - 1]; if (last && a <= last[1] + 4) last[1] = Math.max(last[1], b); else out.push([a, b]); }
    this.changed(out.map(([a, b]) => [base + a * PAGE, base + b * PAGE]));
  }

  /** Moves the loaded stars to where they are `years` from now. The caller sends the stars to the screen. */
  setYears(years: number) {
    this.years = years;
    for (const t of this.tiles.values()) this.place(t);
  }

  /** Slots to search for a star near a view ray: the base stars, and cubes that the ray's cone touches and that hold stars bright enough. */
  *along(obs: Vec3, ray: Vec3, maxAngle: number, limitMag: number): Generator<[number, number]> {
    yield [0, this.cat.base];
    const roam = Math.abs(this.years) * 127 * this.index.velStep;
    for (const t of this.tiles.values()) {
      const b = this.bands[t.band], r = b.size * 0.8661 + roam, h = b.size / 2;
      const x = t.corner[0] + h - obs[0], y = t.corner[1] + h - obs[1], z = t.corner[2] + h - obs[2], d = Math.hypot(x, y, z);
      if (d > r) {
        if (b.magMin + 5 * Math.log10((d - r) / 32.61563777) > limitMag) continue;
        if (Math.acos(Math.max(-1, Math.min(1, (x * ray[0] + y * ray[1] + z * ray[2]) / d))) > maxAngle + Math.asin(r / d)) continue;
      }
      yield* this.slots(t);
    }
  }

  /** Slots to search for the star nearest to `p`, given that one is known within `dist`. */
  *around(p: Vec3, dist: number): Generator<[number, number]> {
    const roam = Math.abs(this.years) * 127 * this.index.velStep;
    for (const t of this.tiles.values()) {
      const size = this.bands[t.band].size;
      if ([0, 1, 2].every((k) => p[k] > t.corner[k] - dist - roam && p[k] < t.corner[k] + size + dist + roam)) yield* this.slots(t);
    }
  }

  private *slots(t: Tile): Generator<[number, number]> {
    const { base } = this.cat;
    for (let i = 0; i < t.pages.length; i++) {
      let j = i;
      while (j + 1 < t.pages.length && t.pages[j + 1] === t.pages[j] + 1) j++;
      yield [base + t.pages[i] * PAGE, base + (t.pages[j] + 1) * PAGE];
      i = j;
    }
  }
}
