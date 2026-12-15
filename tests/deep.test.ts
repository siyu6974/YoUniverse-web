import { describe, expect, it } from 'vitest';
import { EMPTY_MAG, makeCatalog, nearestStar, pickStar, starAbsMag, starPos } from '../src/catalog';
import { cubesOf, DeepSky, PAGE, type DeepIndex } from '../src/deep';
import type { Vec3 } from '../src/math';
// @ts-expect-error plain script
import { cubesOf as packedCubes, packBands, sameStar, VEL_STEP } from '../scripts/build-deep-sky.mjs';

// Two bands: bright stars (0 to 1) in 4 cubes a side out to 400 ly, faint ones (4 to 5) in 8 a side out to 400 ly.
const SPEC = [[0, 1, 400, 4], [4, 5, 400, 8]];
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const kept: number[][] = SPEC.map(([lo], b) => {
  const out: number[] = [];
  while (out.length < (b ? 24000 : 4000)) {
    const p = [rnd(), rnd(), rnd()].map((v) => v * 800 - 400);
    if (Math.hypot(...p) < 400) out.push(...p, 20 * VEL_STEP, -6 * VEL_STEP, 0, lo + rnd(), 0.8);
  }
  return out;
});
const packed = packBands(kept, (x: number) => x, SPEC) as { index: DeepIndex; counts: Uint16Array; files: Record<string, Uint8Array> };
packed.index.bands[1].reach = 120;

function sky(room: number) {
  const base = new ArrayBuffer(20), f = new Float32Array(base);
  f[3] = 4.83;
  const cat = makeCatalog(base, new Uint32Array([0, 0]).buffer, {}, room);
  const reads: number[] = [], changes: [number, number][][] = [];
  const deep = new DeepSky(cat, packed.index, packed.counts, async (file, from, to) => { reads.push(to - from); return packed.files[file].slice(from, to); }, (r) => changes.push(r));
  const idle = async () => { while (deep.busy) await new Promise((r) => setTimeout(r)); };
  return { cat, deep, reads, changes, idle };
}
const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Every packed star with its position and magnitude, straight from the input. */
const all = kept.flatMap((a, b) => Array.from({ length: a.length / 8 }, (_, i) => ({ b, p: a.slice(i * 8, i * 8 + 3), m: a[i * 8 + 6] })));

describe('deep sky', () => {
  it('walks the cubes in the order they were packed', () => {
    for (const n of [1, 4, 16]) expect([...cubesOf(n)]).toEqual((packedCubes(n) as number[][]).flat());
  });

  it('knows a star of the base catalogue again, also one that moves fast', () => {
    expect(sameStar(2, 1, 0.01)).toBe(true);
    expect(sameStar(42, 0.02, 4.1)).toBe(true); // Omicron2 Eridani
    expect(sameStar(42, 0.02, 0.05)).toBe(false);
    expect(sameStar(6, 1.4, 0.15)).toBe(false); // the companion of Zeta2 Cancri is a star of its own
  });

  it('loads every star that can be seen, in its place, and little else', async () => {
    const { cat, deep, idle } = sky(40000), at: Vec3 = [150, -60, 30];
    deep.see(at); await idle();
    const seen = all.filter((s) => dist(s.p, at) < packed.index.bands[s.b].reach);
    const slots: number[] = [];
    for (let i = 1; i < cat.count; i++) if (starAbsMag(cat, i) < EMPTY_MAG) slots.push(i);
    expect(slots.length).toBe(deep.loaded);
    expect(deep.loaded).toBeLessThan(all.length);
    for (const s of seen.slice(0, 300)) {
      const hit = slots.find((i) => dist(starPos(cat, i), s.p) < 0.01)!;
      expect(hit).toBeDefined();
      expect(starAbsMag(cat, hit)).toBeCloseTo(s.m, 2);
      expect(deep.indexOf(cat.ids[hit])).toBe(hit);
    }
  });

  it('finds the same star by pointing at it as a search of everything would', async () => {
    const { cat, deep, idle } = sky(40000), at: Vec3 = [10, 20, -5];
    deep.see(at); await idle();
    for (let k = 0; k < 40; k++) {
      const d = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], l = Math.hypot(...d), ray = d.map((v) => v / l) as Vec3;
      expect(pickStar(cat, at, ray, 0.05, 7, deep.along(at, ray, 0.05, 7))?.index).toBe(pickStar(cat, at, ray, 0.05, 7, [[0, cat.count]])?.index);
      const p = d.map((v) => v * 100) as Vec3, rough = nearestStar(cat, p);
      expect(Math.min(rough.dist, nearestStar(cat, p, deep.around(p, rough.dist)).dist)).toBe(nearestStar(cat, p, [[0, cat.count]]).dist);
    }
  });

  it('keeps held stars in their slots while the visitor travels through a small memory', async () => {
    const { cat, deep, idle } = sky(PAGE * 60), ids = [1_000_000, 1_000_000 + 600, 1_000_000 + 2500];
    await deep.hold('culture', ids);
    const slots = ids.map((i) => deep.indexOf(i)), before = slots.map((i) => starPos(cat, i));
    expect(slots.every((i) => i > 0)).toBe(true);
    for (let x = -350; x <= 350; x += 100) { deep.see([x, 0, 0]); await idle(); }
    expect(ids.map((i) => deep.indexOf(i))).toEqual(slots);
    expect(slots.map((i) => starPos(cat, i))).toEqual(before);
    expect(cat.count).toBeLessThanOrEqual(cat.ids.length);
  });

  it('moves stars with the clock, those that arrive later too, and back', async () => {
    const { cat, deep } = sky(40000), id = 1_000_000 + 3;
    deep.setYears(50000);
    await deep.hold('a', [id]);
    const i = deep.indexOf(id), then = starPos(cat, i), home = deep.home(i);
    expect(then[0] - home[0]).toBeCloseTo(20 * VEL_STEP * 50000, 3);
    deep.setYears(0);
    starPos(cat, i).forEach((v, k) => expect(v).toBeCloseTo(home[k], 3));
  });

  it('gets a star that is asked for just after its load was called off', async () => {
    const { cat } = sky(40000);
    const slow = (f: string, from: number, to: number, signal: AbortSignal) => new Promise<Uint8Array>((ok, no) => {
      const t = setTimeout(() => ok(packed.files[f].slice(from, to)), 20);
      signal.addEventListener('abort', () => { clearTimeout(t); setTimeout(() => no(new Error('aborted')), 20); });
    });
    const deep = new DeepSky(cat, packed.index, packed.counts, slow, () => {});
    deep.see([-300, 0, 0]); deep.see([300, 0, 0]);
    // Stars all over the faint band: some were on their way to the first place.
    const ids = Array.from({ length: 30 }, (_, i) => 1_000_000 + 500 + i * 100);
    await deep.hold('culture', ids);
    expect(ids.filter((i) => deep.indexOf(i) < 0)).toEqual([]);
  });

  it('asks again for what failed, and never answers for stars it does not have', async () => {
    const base = sky(40000); let fail = true;
    const deep = new DeepSky(base.cat, packed.index, packed.counts, async (f, a, z) => { if (fail) throw new Error('offline'); return packed.files[f].slice(a, z); }, () => {});
    await deep.hold('a', [1_000_005]);
    expect(deep.indexOf(1_000_005)).toBe(-1);
    fail = false;
    await deep.hold('a', [1_000_005]);
    expect(deep.indexOf(1_000_005)).toBeGreaterThan(0);
    for (const bad of [5, 999_999, 1_000_000 + packed.index.total, 1_000_000.5]) { expect(deep.knows(bad)).toBe(false); expect(deep.indexOf(bad)).toBe(-1); }
  });
});
