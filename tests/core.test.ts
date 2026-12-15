import { describe, expect, it } from 'vitest';
import { makeCatalog, nearestStar, pickStar } from '../src/catalog';
import { decodeCulture, encodeCulture, forLink, polylinesOf, sanitizeCulture, segmentsOf, type SkyCulture } from '../src/culture';
import { apparentMagnitude, cameraBasis, limitingMagnitude, splitHiLo, yawPitchOf } from '../src/math';
import { anchorWeights } from '../src/renderer';

function tinyCatalog(stars: [number, number, number, number][]) {
  const buf = new ArrayBuffer(stars.length * 20), dv = new DataView(buf), meta = new Uint32Array(stars.length * 2);
  stars.forEach((s, i) => { s.forEach((v, k) => dv.setFloat32(i * 20 + k * 4, v, true)); meta[i * 2] = 100 + i; meta[i * 2 + 1] = i; });
  return makeCatalog(buf, meta.buffer, { 0: ['Alpha', '', 'G2V'] });
}

const culture = (): SkyCulture => ({
  format: 'youniverse-culture', v: 1, id: 'abc', name: 'Test', origin: 'mine', vantage: { pos: [1, 2, 3], label: 'near X' },
  constellations: [{ id: 'k1', name: 'Heron', story: 'A bird.', lines: [[100, 101, 102]] }],
});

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
