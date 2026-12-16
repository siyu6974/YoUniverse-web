import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makeCatalog, nearestStar, pickStar } from '../src/catalog';
import { decodeCulture, encodeCulture, forLink, polylinesOf, sanitizeCulture, segmentsOf, type SkyCulture } from '../src/culture';
import { apparentMagnitude, cameraBasis, limitingMagnitude, NORTH, rollTo, splitHiLo, yawPitchOf, type Vec3 } from '../src/math';
import { anchorWeights } from '../src/renderer';
import { dialogFrame, enterSubmits } from '../src/dialog';

function tinyCatalog(stars: [number, number, number, number][]) {
  const buf = new ArrayBuffer(stars.length * 20), dv = new DataView(buf), meta = new Uint32Array(stars.length * 2);
  stars.forEach((s, i) => { s.forEach((v, k) => dv.setFloat32(i * 20 + k * 4, v, true)); meta[i * 2] = 100 + i; meta[i * 2 + 1] = i; });
  return makeCatalog(buf, meta.buffer, { 0: ['Alpha', '', 'G2V'] });
}

const culture = (): SkyCulture => ({
  format: 'youniverse-culture', v: 1, id: 'abc', name: 'Test', origin: 'mine', vantage: { pos: [1, 2, 3], label: 'near X' },
  constellations: [{ id: 'k1', name: 'Heron', story: 'A bird.', lines: [[100, 101, 102]] }],
});

import { lineStrength } from '../src/shape';
describe('magnitudes', () => {
  it('equals absolute magnitude at 10 parsecs', () => expect(apparentMagnitude(4.83, 32.6156)).toBeCloseTo(4.83, 5));
  it('gives the Sun about -26.7 from 1 AU', () => expect(apparentMagnitude(4.83, 1 / 63241.1)).toBeCloseTo(-26.74, 1));
  it('reaches fainter stars as the view narrows', () => expect(limitingMagnitude(10)).toBeGreaterThan(limitingMagnitude(60)));
});

describe('camera', () => {
  it('builds an orthonormal basis and round-trips yaw and pitch', () => {
    const b = cameraBasis(0.7, -0.3);
    const d = (a: number[], c: number[]) => a[0] * c[0] + a[1] * c[1] + a[2] * c[2];
    expect(d(b.forward, b.right)).toBeCloseTo(0); expect(d(b.forward, b.up)).toBeCloseTo(0); expect(d(b.up, b.up)).toBeCloseTo(1);
    const yp = yawPitchOf(b.forward);
    expect(yp.yaw).toBeCloseTo(0.7); expect(yp.pitch).toBeCloseTo(-0.3);
  });
  it('splits positions without losing precision', () => {
    const { hi, lo } = splitHiLo([1234.56789012345, -0.000001234, 9e6 + 0.123]);
    expect(hi[0] + lo[0]).toBe(1234.56789012345); expect(hi[2] + lo[2]).toBe(9e6 + 0.123);
  });
});

describe('picking', () => {
  const cat = tinyCatalog([[10, 0, 0, 1], [10, 0.05, 0, 9], [0, 10, 0, 1], [-10, 0, 0, 1]]);
  it('picks the star along the ray and ignores ones behind', () => {
    expect(pickStar(cat, [0, 0, 0], [1, 0, 0], 0.02, 7)?.index).toBe(0);
    expect(pickStar(cat, [0, 0, 0], [0, 0, 1], 0.02, 7)).toBeNull();
  });
  it('changes with the observer position', () => expect(pickStar(cat, [0, 9, 0], [0, 1, 0], 0.02, 7)?.index).toBe(2));
  it('finds the nearest star and maps ids', () => {
    expect(nearestStar(cat, [-9, 0, 0]).index).toBe(3);
    expect(cat.indexOfId.get(102)).toBe(2);
  });
});

describe('cultures', () => {
  it('round-trips through a share link', async () => {
    const code = await encodeCulture(culture());
    expect(code).toMatch(/^[\w-]+$/);
    expect(sanitizeCulture(await decodeCulture(code)).constellations[0].lines).toEqual([[100, 101, 102]]);
  });
  it('never lets a link claim to be traditional or yours, but keeps the AI mark', () => {
    expect(sanitizeCulture({ ...culture(), origin: 'traditional' }).origin).toBe('shared');
    expect(sanitizeCulture({ ...culture(), origin: 'mine' }).origin).toBe('shared');
    expect(sanitizeCulture({ ...culture(), origin: 'ai' }).origin).toBe('ai');
  });
  it('drops unknown stars, unsafe artwork and junk', () => {
    const raw = culture() as unknown as { constellations: Record<string, unknown>[] };
    raw.constellations[0].artwork = { src: 'javascript:alert(1)', anchors: [{ uv: [0, 0], star: 100 }, { uv: [1, 0], star: 101 }, { uv: [0, 1], star: 102 }] };
    raw.constellations.push({ id: 'k2', name: 'Ghost', lines: [[999, 998]] }, { nonsense: true });
    const c = sanitizeCulture(raw, { knownStar: (id) => id >= 100 && id <= 102 });
    expect(c.constellations).toHaveLength(1);
    expect(c.constellations[0].artwork).toBeUndefined();
    expect(() => sanitizeCulture({ hello: 1 })).toThrow();
  });
  it('keeps URL artwork in links and leaves uploaded pictures out', () => {
    const c = culture();
    const anchors = [{ uv: [0, 0] as [number, number], star: 100 }, { uv: [1, 0] as [number, number], star: 101 }, { uv: [0, 1] as [number, number], star: 102 }];
    c.constellations[0].artwork = { src: 'data:image/png;base64,AAAA', anchors };
    c.constellations.push({ id: 'k2', name: 'B', lines: [[100, 102]], artwork: { src: 'https://example.org/a.png', anchors } });
    const out = forLink(c);
    expect(out.droppedArtwork).toBe(1);
    expect(out.culture.constellations[0].artwork).toBeUndefined();
    expect(out.culture.constellations[1].artwork?.src).toBe('https://example.org/a.png');
    expect(c.constellations[0].artwork).toBeDefined();
  });
  it('converts between polylines and segments', () => {
    expect(segmentsOf([[1, 2, 3], [3, 2], [4, 4]])).toEqual([[1, 2], [2, 3]]);
    expect(polylinesOf([[1, 2], [2, 3], [5, 6]])).toEqual([[1, 2, 3], [5, 6]]);
  });
});

describe('artwork anchors', () => {
  it('gives each anchor full weight at its own image point', () => {
    const uv: [number, number][] = [[0.2, 0.3], [0.8, 0.25], [0.5, 0.9]];
    const m = anchorWeights(uv)!;
    const w = (u: number, v: number) => [0, 1, 2].map((r) => m[r] * u + m[3 + r] * v + m[6 + r]);
    uv.forEach(([u, v], i) => w(u, v).forEach((x, j) => expect(x).toBeCloseTo(i === j ? 1 : 0)));
    expect(anchorWeights([[0, 0], [0.5, 0.5], [1, 1]])).toBeNull();
  });
});

import { distortion, fadeFor, shapeSignature } from '../src/shape';

describe('figure fading', () => {
  const stars: [number, number, number][] = [[100, 0, 0], [100, 10, 0], [100, 0, 14], [103, 9, 9]];
  const ref = shapeSignature(stars, [0, 0, 0]);
  it('shows a figure fully where it was drawn', () => {
    expect(distortion(ref, shapeSignature(stars, [0, 0, 0]))).toBe(0);
    expect(fadeFor(0)).toBe(1);
  });
  it('does not fade a figure that only looks smaller from further back', () => {
    const d = distortion(ref, shapeSignature(stars, [-300, 0, 0]));
    expect(d).toBeLessThan(0.05);
    expect(fadeFor(d)).toBe(1);
  });
  it('bends more the closer the observer gets to the figure, and removes it once scrambled', () => {
    const near = distortion(ref, shapeSignature(stars, [0, 20, 0])), inside = distortion(ref, shapeSignature(stars, [101, 4, 3]));
    expect(inside).toBeGreaterThan(near);
    expect(fadeFor(0.3)).toBe(0);
  });
  it('removes every figure far enough from where it was drawn, even an undistorted one', () => {
    expect(fadeFor(0, 100)).toBe(1);
    expect(fadeFor(0, 400)).toBeGreaterThan(0);
    expect(fadeFor(0, 400)).toBeLessThan(1);
    expect(fadeFor(0, 700)).toBe(0);
  });
  it('fades monotonically in between', () => {
    expect(fadeFor(0.14)).toBeGreaterThan(fadeFor(0.2));
    expect(fadeFor(0.2)).toBeGreaterThan(0);
  });
  it('handles two-star figures by their separation', () => {
    const two = stars.slice(0, 2), r = shapeSignature(two, [0, 0, 0]);
    expect(distortion(r, shapeSignature(two, [0, 0, 0]))).toBe(0);
    expect(distortion(r, shapeSignature(two, [90, 5, 0]))).toBeGreaterThan(0.5);
  });
});

import { affineDir, fitBase, homeScale, pinUv, warpDir } from '../src/rig';
import { dot as rdot, normalize as rnorm, sub as rsub, type Vec3 as RVec } from '../src/math';

describe('artwork rig', () => {
  type UV3 = [[number, number], [number, number], [number, number]];
  const stars: RVec[] = [[10, 40, 5], [-12, 60, 8], [4, 30, -14], [-3, 25, 2], [8, 80, -6], [0, 4, -0.5]];
  const anchorUv: UV3 = [[0.2, 0.3], [0.8, 0.25], [0.5, 0.85]];
  const dirsFrom = (p: RVec) => stars.map((s) => rnorm(rsub(s, p)));
  const home: RVec = [0, 0, 0], away: RVec = [1.5, 2, -1];
  const homeAnchors = dirsFrom(home).slice(0, 3) as [RVec, RVec, RVec];
  const pinsAt = (p: RVec, n = stars.length) => {
    const h = dirsFrom(home), now = dirsFrom(p);
    return stars.slice(0, n).map((_, i) => {
      const uv = pinUv(h[i], anchorUv, homeAnchors)!;
      return { uv, dir: now[i], scale: homeScale(uv, anchorUv, homeAnchors) };
    });
  };
  const angle = (a: RVec, b: RVec) => Math.acos(Math.min(1, rdot(a, b)));

  it('puts each anchor star on its own anchor point', () => {
    const pins = pinsAt(home);
    for (let i = 0; i < 3; i++) { expect(pins[i].uv[0]).toBeCloseTo(anchorUv[i][0], 6); expect(pins[i].uv[1]).toBeCloseTo(anchorUv[i][1], 6); }
  });
  it('leaves the picture exactly as placed when seen from where it was drawn', () => {
    const pins = pinsAt(home), B = fitBase(pins)!;
    for (const uv of [[0.1, 0.1], [0.5, 0.5], [0.9, 0.7]] as [number, number][]) {
      expect(angle(warpDir(uv, B, pins), affineDir(uv, anchorUv, homeAnchors))).toBeLessThan(1e-6);
    }
  });
  it('keeps the stars of the figure under their spots on the picture after travelling', () => {
    const pins = pinsAt(away, 5), B = fitBase(pins)!;
    const nowAnchors = dirsFrom(away).slice(0, 3) as [RVec, RVec, RVec];
    for (const i of [3, 4]) {
      const plain = angle(affineDir(pins[i].uv, anchorUv, nowAnchors), pins[i].dir);
      expect(plain).toBeGreaterThan(0.005);
      expect(angle(warpDir(pins[i].uv, B, pins), pins[i].dir)).toBeLessThan(plain / 20);
    }
  });
  it('lets go of a near star that has run far from its spot, without dragging the rest', () => {
    const pins = pinsAt(away), B = fitBase(pins)!; // the sixth star is 4 ly from home and swings wildly
    expect(angle(dirsFrom(home)[5], pins[5].dir)).toBeGreaterThan(0.4);
    for (const i of [0, 1, 2, 3, 4]) expect(angle(warpDir(pins[i].uv, B, pins), pins[i].dir)).toBeLessThan(0.01);
    const calm = fitBase(pinsAt(away, 5))!;
    expect(angle(warpDir([0.5, 0.5], B, pins), warpDir([0.5, 0.5], calm, pinsAt(away, 5)))).toBeLessThan(0.03);
  });
});

import { fmtMag } from '../src/math';
describe('magnitude readout', () => {
  it('never shows a negative zero', () => {
    expect(fmtMag(-0.04)).toBe('0.0');
    expect(fmtMag(-0.06)).toBe('-0.1');
    expect(fmtMag(1.234)).toBe('1.2');
  });
});

import { readWithProgress } from '../src/catalog';
describe('catalogue download', () => {
  it('reports every chunk and returns the whole body', async () => {
    const parts = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
    const body = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(p); c.close(); } });
    const seen: number[] = [];
    const buf = await readWithProgress(new Response(body), (n) => seen.push(n));
    expect(seen.reduce((a, b) => a + b, 0)).toBe(5);
    expect([...new Uint8Array(buf)]).toEqual([1, 2, 3, 4, 5]);
  });
  it('fails on a missing file instead of parsing an error page', async () => {
    await expect(readWithProgress(new Response('nope', { status: 404 }), () => {})).rejects.toThrow('404');
  });
});

import { searchStars } from '../src/search';
import { designation } from '../src/catalog';
describe('star search', () => {
  const names = { 0: ['Sol', '', ''], 1: ['Sirius', '9Alp CMa', ''], 2: ['Betelgeuse', '58Alp Ori', ''], 3: ['', '34Del Ori', ''], 4: ['Rigel', '19Bet Ori', ''] } as Record<number, [string, string, string]>;
  const meta = new Uint32Array([0, 0, 1, 32349, 2, 27989, 3, 25930, 4, 24436, 5, 999]);
  const cat = makeCatalog(new ArrayBuffer(6 * 20), meta.buffer, names);
  const found = (q: string) => searchStars(cat, q).map((h) => h.index);
  it('finds proper names from their first letters, in any case', () => {
    expect(found('sir')).toEqual([1]);
    expect(found('RIGEL')).toEqual([4]);
  });
  it('finds designations written short, long or by number', () => {
    expect(found('alpha ori')).toEqual([2]);
    expect(found('alp ori')).toEqual([2]);
    expect(found('58 ori')).toEqual([2]);
    expect(found('delta orionis')).toEqual([3]);
    expect(found('alpha canis')).toEqual([]);
    expect(found('ori')).toEqual([2, 3, 4]);
  });
  it('puts a designation named exactly ahead of names that merely contain the letters', () => {
    const c2 = makeCatalog(new ArrayBuffer(3 * 20), new Uint32Array([0, 0, 1, 0, 2, 0]).buffer, { 0: ['Proxima', 'Alp2Cen', ''], 1: ['', 'Xi Peg', ''], 2: ['', 'Alp Mus', ''] });
    expect(searchStars(c2, 'xi').map((h) => h.index)).toEqual([1]);
    expect(searchStars(c2, 'mu').map((h) => h.index)).toEqual([2]);
  });
  it('spaces packed designations', () => {
    expect(['58Alp Ori', 'Mu 1Sco', '1Pi 3Ori', '12Alp2CVn', '61 Cyg', 'Alp Car'].map(designation)).toEqual(['58 Alp Ori', 'Mu1 Sco', '1 Pi3 Ori', '12 Alp2 CVn', '61 Cyg', 'Alp Car']);
  });
  it('finds Hipparcos numbers', () => {
    expect(found('HIP 27989')).toEqual([2]);
    expect(found('hip27989')).toEqual([2]);
    expect(found('999')).toEqual([5]);
    expect(found('HIP 1')).toEqual([]);
    expect(found('hip 0')).toEqual([]);
  });
  it('returns nothing for an empty or unknown query', () => {
    expect(found('  ')).toEqual([]);
    expect(found('zzz')).toEqual([]);
  });
});

describe('hover picking', () => {
  it('looks again only when the pointer or the view has moved', async () => {
    const { hoverChanged } = await import('../src/pick');
    const view = [200, 300, 0, 0, 0, 1.2, 0.2, 60, 1440, 900];
    expect(hoverChanged(null, view)).toBe(true);
    expect(hoverChanged([...view], [...view])).toBe(false);
    for (let i = 0; i < view.length; i++) {
      const moved = [...view];
      moved[i] += 0.001;
      expect(hoverChanged(view, moved)).toBe(true);
    }
  });
});

describe('stars drifting over time', () => {
  it('moves each star along its velocity and back again, leaving brightness and colour alone', async () => {
    const { driftStars, yearsLabel } = await import('../src/drift');
    const data = new Float32Array([1, 2, 3, 4.8, 9, /**/ 10, 20, 30, -1, 7]);
    const home = new Float32Array([1, 2, 3, 10, 20, 30]);
    const vel = new Float32Array([0.001, 0, -0.002, 0, 0, 0]);
    driftStars(data, home, vel, 1000);
    [2, 2, 1, 4.8, 9, 10, 20, 30, -1, 7].forEach((v, i) => expect(data[i]).toBeCloseTo(v, 5));
    driftStars(data, home, vel, -500);
    [0.5, 2, 4].forEach((v, i) => expect(data[i]).toBeCloseTo(v, 5));
    driftStars(data, home, vel, 0);
    expect([...data.subarray(0, 3)]).toEqual([1, 2, 3]);
    expect(yearsLabel(0)).toBe('Now');
    expect(yearsLabel(12000)).toBe('12,000 years from now');
    expect(yearsLabel(-3500)).toBe('3,500 years ago');
  });
});

describe('pictures when the clock moves', () => {
  it('keeps pins on stars that drift together and lets go of a runaway', async () => {
    const { heldPins } = await import('../src/drift');
    const then: [number, number, number][] = [[1, 0, 0], [1, 0.1, 0], [1, 0, 0.1], [1, 0.1, 0.1], [1, 0.05, 0.05]];
    const together = then.map(([x, y, z]) => [x, y + 0.3, z] as [number, number, number]);
    expect(heldPins(then, together)).toEqual([0, 1, 2, 3, 4]);
    const runaway = together.map((p, i) => (i === 4 ? [p[0], p[1] + 0.2, p[2]] : p) as [number, number, number]);
    expect(heldPins(then, runaway)).toEqual([0, 1, 2, 3]);
    expect(heldPins(then, then)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('dialogs and the on-screen keyboard', () => {
  it('keeps the dialog inside what the keyboard leaves visible', () => {
    // A phone 844 tall whose keyboard leaves the top 480 visible: the dialog must end at 480, not at 844.
    expect(dialogFrame(844, 0, 480)).toEqual({ top: 0, height: 480 });
    // The browser may also slide the page up under the keyboard.
    expect(dialogFrame(844, 120, 480)).toEqual({ top: 120, height: 480 });
    // No keyboard: the whole screen.
    expect(dialogFrame(844, 0, 844)).toEqual({ top: 0, height: 844 });
  });
  it('lets Enter in a one-line field press the main button, but not in a story box', () => {
    expect(enterSubmits('INPUT', 'text')).toBe(true);
    expect(enterSubmits('INPUT', 'url')).toBe(true);
    expect(enterSubmits('TEXTAREA', 'textarea')).toBe(false);
    expect(enterSubmits('INPUT', 'range')).toBe(false);
    expect(enterSubmits('BUTTON', 'submit')).toBe(false);
  });
});

describe('which way is up', () => {
  const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
  const ups: Vec3[] = [NORTH, [0, 0, -1], [0.6, 0, 0.8], [1, 0, 0], [0.1, -0.7, 0.2]];
  it('looks at the same spot whatever is up, with that up towards the top of the screen', () => {
    for (const up of ups) {
      const dir: Vec3 = [0.36, 0.48, 0.8], { yaw, pitch } = yawPitchOf(dir, up), b = cameraBasis(yaw, pitch, up);
      close(b.forward, dir);
      expect(b.up[0] * up[0] + b.up[1] * up[1] + b.up[2] * up[2]).toBeGreaterThan(0);
      expect(b.right[0] * up[0] + b.right[1] * up[1] + b.right[2] * up[2]).toBeCloseTo(0, 6);
    }
  });
  it('turns the sky upside down for the Southern Hemisphere', () => {
    const dir: Vec3 = [0.6, 0.8, 0], n = cameraBasis(yawPitchOf(dir).yaw, 0), q = yawPitchOf(dir, [0, 0, -1]), s = cameraBasis(q.yaw, q.pitch, [0, 0, -1]);
    close(s.up, n.up.map((v) => -v)); close(s.right, n.right.map((v) => -v));
  });
  it('starts a turn from exactly the picture that was on screen', () => {
    for (const from of ups) for (const to of ups) {
      const a = cameraBasis(0.7, 0.4, from, 0.3), q = yawPitchOf(a.forward, to), b = cameraBasis(q.yaw, q.pitch, to, rollTo(a.forward, a.up, to));
      close(b.up, a.up); close(b.right, a.right);
    }
  });
  it('keeps a valid up from a file and drops a bad one', () => {
    const c = (up: unknown) => sanitizeCulture({ format: 'youniverse-culture', vantage: { pos: [0, 0, 0], up }, constellations: [] }).vantage.up;
    expect(c([0, 0, -2])).toEqual([0, 0, -1]);
    for (const bad of [undefined, [0, 0, 0], [0, 1], ['a', 0, 1], [NaN, 0, 1]]) expect(c(bad)).toBeUndefined();
  });
});

import { sanitizeCulture as cleanNames } from '../src/culture';
describe('names for single stars', () => {
  const base = { format: 'youniverse-culture', v: 1, id: 'x', name: 'X', vantage: { pos: [0, 0, 0] }, constellations: [] };
  it('are kept when sound, once per star, and dropped when not', () => {
    const stars = [{ star: 5, name: 'The Hock', note: 'Bright.' }, { star: 5, name: 'Again' }, { star: 6, name: '' }, { star: 99, name: 'Unknown' }, { star: 1.5, name: 'Half' }, null, { star: 7, name: 'A'.repeat(500) }];
    const c = cleanNames({ ...base, stars }, { knownStar: (id) => id < 50 });
    expect(c.stars!.map((s) => s.star)).toEqual([5, 7]);
    expect(c.stars![0]).toEqual({ star: 5, name: 'The Hock', note: 'Bright.' });
    expect(c.stars![1].name.length).toBe(60);
  });
  it('are left out when there are none', () => { expect('stars' in cleanNames({ ...base, stars: 'no' })).toBe(false); });
  it('travel in a share link', async () => {
    const c = cleanNames({ ...base, stars: [{ star: 5, name: 'The Hock', note: 'Bright.' }], constellations: [{ id: 'a', name: 'A', lines: [[1, 2]] }] });
    expect(cleanNames(await decodeCulture(await encodeCulture(c))).stars).toEqual(c.stars);
  });
  it('are given in every bundled AI culture, each name and star once', () => {
    for (const { id } of (JSON.parse(readFileSync('public/cultures/index.json', 'utf8')) as { id: string; origin: string }[]).filter((x) => x.origin === 'ai')) {
      const raw = JSON.parse(readFileSync(`public/cultures/${id}.json`, 'utf8')), c = cleanNames(raw, { trusted: true });
      expect(c.stars!.length, id).toBeGreaterThanOrEqual(12);
      expect(c.stars, id).toEqual(raw.stars);
      expect(new Set(c.stars!.map((s) => s.name)).size, id).toBe(c.stars!.length);
    }
  });
});

describe('lines and pictures together', () => {
  it('draws lines faintly under a picture and fully without one', () => {
    expect(lineStrength(1, 0)).toBe(1);
    expect(lineStrength(1, 1)).toBeCloseTo(0.3);
    expect(lineStrength(0.5, 0.5)).toBeCloseTo(0.15);
    expect(lineStrength(0, 0)).toBe(0);
  });
  it('brings the lines back as the picture fades before its figure', () => {
    expect(lineStrength(0.8, 0.4)).toBeGreaterThan(lineStrength(0.8, 0.8));
  });
});
