// Packs the Gaia rows fetched by scripts/fetch-gaia.mjs into the deep catalogue the app streams.
//   node scripts/build-deep-sky.mjs <folder with the rows> <output folder>
//
// Stars are split into bands of absolute magnitude, and each band into cubes. A visitor needs a band's stars only as far as
// its brightest one can be seen, so a few hundred cubes hold everything in sight of any place. Stars the base catalogue
// (HYG) already has are left out.
//   index.json    { first, total, velStep, bands: [{ file, stars, reach, extent, cells, magMin, magSpan }], colours: 256 of [r, g, b] }
//   counts.z      gzipped, u16 per cube: how many stars it holds. Band after band, cubes in Morton order, only those touching the band's sphere.
//   band-N.bin    11 bytes per star: u16 x, y, z inside the cube, i8 velocity x, y, z, u8 absolute magnitude, u8 colour.
// A star's id is `first` plus its place in these files. Ids are used by saved sky cultures, so a published set must never be reordered.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bvToRgb, velocityOf } from './build-catalog.mjs';

export const FIRST_ID = 1_000_000, RECORD = 11, LY_PER_PC = 3.261563777;
/** Speed of one step of the velocity bytes, in light-years per year (2 km/s). */
export const VEL_STEP = 2 / 299792.458;
/** Faintest apparent magnitude drawn at the normal field of view: the limiting magnitude and the fade below it. */
const FAINTEST = 8.05;
const NEAR = 1000 * LY_PER_PC, FAR = 3000 * LY_PER_PC;
// [brightest, faintest absolute V magnitude, how far the data is complete, cubes along each axis]
export const BANDS = [[-10, -2, FAR, 1], [-2, -1, FAR, 16], [-1, 0, FAR, 16], [0, 1, NEAR, 16], [1, 2, NEAR, 16], [2, 3, NEAR, 32], [3, 4, NEAR, 32], [4, 5, NEAR, 64], [5, 6, NEAR, 64]];
export const reachOf = (mag) => 10 * LY_PER_PC * 10 ** ((FAINTEST - mag) / 5);

/** Cube coordinates in Morton order, keeping only cubes that touch the sphere the band covers. The app walks them the same way. */
export function cubesOf(n) {
  const out = [], bits = Math.log2(n), half = n / 2;
  const near = (v) => (v >= half ? v - half : half - v - 1) / half;
  for (let m = 0; m < n ** 3; m++) {
    let x = 0, y = 0, z = 0;
    for (let b = 0; b < bits; b++) { x |= (m >> (3 * b) & 1) << b; y |= (m >> (3 * b + 1) & 1) << b; z |= (m >> (3 * b + 2) & 1) << b; }
    if (n === 1 || near(x) ** 2 + near(y) ** 2 + near(z) ** 2 <= 1) out.push([x, y, z]);
  }
  return out;
}

/** The rows of one reply: a null-flag byte and eight big-endian integers each, base64 inside the XML. */
function* rowsOf(file) {
  const text = gunzipSync(readFileSync(file)).toString('latin1');
  const a = text.indexOf('>', text.indexOf('<STREAM')) + 1, b = text.indexOf('</STREAM>');
  if (a <= 0 || b < 0) return;
  const buf = Buffer.from(text.slice(a, b), 'base64');
  if (buf.length % 33) throw new Error(`${file}: ${buf.length} bytes is not a whole number of rows`);
  for (let o = 0; o < buf.length; o += 33) {
    const nulls = buf[o], v = (k) => (nulls & (128 >> k) ? NaN : buf.readInt32BE(o + 1 + 4 * k));
    yield { ra: v(0) / 1e4, dec: v(1) / 1e4, plx: v(2) / 1e3, pmra: v(3), pmdec: v(4), rv: v(5), g: v(6) / 100, c: v(7) / 100 };
  }
}

const D = Math.PI / 180;
const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/** Gaia's G to Johnson V (Gaia DR3 documentation, table 5.9). Stars with no colour are taken as sun-like. */
const toV = (g, x) => g + 0.02704 - 0.01424 * x + 0.2156 * x * x - 0.01426 * x ** 3;

/**
 * Whether a Gaia star is one the base catalogue has, `sep` arcseconds away and `dm` magnitudes different. The spot is exact for
 * most. Some were given loose positions, above all fast-moving stars (`pm` in arcseconds a year), and need a closer brightness.
 */
export const sameStar = (sep, dm, pm) => (sep < 4 && dm < 1.5) || (sep < Math.max(30, 20 * pm) && dm < 0.4);

/** Least-squares cubic through [x, y] pairs. */
function cubic(pairs) {
  const A = Array.from({ length: 4 }, () => new Float64Array(5));
  for (const [x, y] of pairs) for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) A[i][j] += x ** (i + j); A[i][4] += y * x ** i; }
  for (let i = 0; i < 4; i++) {
    let p = i; for (let r = i; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 5; c++) A[r][c] -= f * A[i][c]; }
  }
  return A.map((r, i) => r[4] / r[i]);
}

/**
 * Sorts stars into cubes and writes the files' contents. `kept` holds, per band, eight numbers per star: x, y, z, velocity
 * x, y, z (light-years, light-years per year), absolute V magnitude and Gaia colour, which `toBv` turns into B-V.
 */
export function packBands(kept, toBv, spec = BANDS) {
  const bands = [], counts = [], files = {};
  let total = 0;
  spec.forEach(([lo, hi, extent, n], b) => {
    const a = kept[b], stars = a.length / 8, cubes = cubesOf(n), size = 2 * extent / n;
    const rank = new Int32Array(n ** 3).fill(-1);
    cubes.forEach(([x, y, z], i) => { rank[(x * n + y) * n + z] = i; });
    const cellOf = (v) => Math.max(0, Math.min(n - 1, Math.floor((v + extent) / size)));
    const at = new Int32Array(stars), order = new Uint32Array(stars);
    for (let i = 0; i < stars; i++) {
      at[i] = rank[(cellOf(a[i * 8]) * n + cellOf(a[i * 8 + 1])) * n + cellOf(a[i * 8 + 2])]; order[i] = i;
      if (at[i] < 0) throw new Error('star outside every cube');
    }
    order.sort((i, j) => at[i] - at[j] || a[i * 8 + 6] - a[j * 8 + 6] || i - j);
    const bytes = Buffer.alloc(stars * RECORD), count = new Uint16Array(cubes.length);
    order.forEach((i, r) => {
      const o = r * RECORD, c = cubes[at[i]];
      if (++count[at[i]] === 0) throw new Error('a cube holds more than 65,535 stars');
      for (let q = 0; q < 3; q++) {
        bytes.writeUInt16LE(clampInt(((a[i * 8 + q] + extent) / size - c[q]) * 65536 - 0.5, 0, 65535), o + 2 * q);
        bytes.writeInt8(clampInt(a[i * 8 + 3 + q] / VEL_STEP, -127, 127), o + 6 + q);
      }
      bytes[o + 9] = clampInt((a[i * 8 + 6] - lo) / (hi - lo) * 256 - 0.5, 0, 255);
      bytes[o + 10] = clampInt((toBv(a[i * 8 + 7]) + 0.4) / 2.4 * 255, 0, 255);
    });
    files[`band-${b}.bin`] = bytes;
    // The brightest band has no upper limit to speak of, so it is loaded whole.
    bands.push({ file: `band-${b}.bin`, stars, reach: Math.round(n === 1 ? 4 * extent : reachOf(lo)), extent, cells: n, magMin: lo, magSpan: hi - lo });
    for (const c of count) counts.push(c);
    total += stars;
  });
  const colours = Array.from({ length: 256 }, (_, i) => bvToRgb(i / 255 * 2.4 - 0.4));
  return { index: { first: FIRST_ID, total, velStep: VEL_STEP, bands, colours }, counts: Uint16Array.from(counts), files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [src, out] = process.argv.slice(2);
  if (!src || !out) { console.error('usage: node scripts/build-deep-sky.mjs <folder with the rows> <output folder>'); process.exit(1); }
  mkdirSync(out, { recursive: true });

  // The base catalogue on the sky, in small bins of declination and right ascension.
  const hyg = new Map(), BIN = 0.05;
  const raBins = (d) => Math.max(1, Math.floor(360 * Math.cos(Math.min(89.99, Math.abs(d)) * D) / BIN));
  const key = (di, ri) => di * 8000 + ri;
  let hygCount = 0;
  for (const line of readFileSync(new URL('../data/source/hygxyz.csv', import.meta.url), 'utf8').split(/\r?\n/).slice(1)) {
    const r = line.split(','), x = +r[7], y = +r[8], z = +r[9], d = Math.hypot(x, y, z);
    if (!(d > 0)) continue;
    const ra = (Math.atan2(y, x) / D + 360) % 360, dec = Math.asin(z / d) / D, di = Math.floor((dec + 90) / BIN);
    const k = key(di, Math.floor(ra / 360 * raBins(di * BIN - 90)));
    const s = { ra, dec, v: +r[4] + 5 * Math.log10(d / (10 * LY_PER_PC)), bv: r[6] === '' ? NaN : +r[6], seen: false };
    if (!hyg.has(k)) hyg.set(k, []);
    hyg.get(k).push(s); hygCount++;
  }
  /** The base catalogue's entry for a Gaia star: same spot in the year 2000, similar brightness. */
  function twin(ra, dec, v, pm) {
    const di = Math.floor((dec + 90) / BIN), cos = Math.cos(dec * D);
    let best = null, bestSep = Infinity;
    for (let i = di - 1; i <= di + 1; i++) {
      const n = raBins(i * BIN - 90), ri = Math.floor(ra / 360 * n);
      for (let j = -1; j <= 1; j++) for (const s of hyg.get(key(i, (ri + j + n) % n)) ?? []) {
        let da = Math.abs(s.ra - ra); if (da > 180) da = 360 - da;
        const sep = Math.hypot(da * cos, s.dec - dec) * 3600, dm = Math.abs(s.v - v);
        if (sep < bestSep && sameStar(sep, dm, pm)) { best = s; bestSep = sep; }
      }
    }
    return best;
  }

  const kept = BANDS.map(() => []), pairs = [], stats = { read: 0, twins: 0, tooBright: 0, outside: 0 };
  const bandOf = (m) => BANDS.findIndex(([a, b]) => m >= a && m < b);
  for (const f of readdirSync(src).filter((f) => f.endsWith('.vot.gz')).sort()) {
    const far = f.startsWith('far');
    for (const s of rowsOf(join(src, f))) {
      stats.read++;
      const c = Number.isNaN(s.c) ? 0.8 : s.c, v = toV(s.g, Math.min(4, c)), pc = 1000 / s.plx, M = v - 5 * Math.log10(pc / 10);
      // Back from Gaia's year, 2016, to 2000.
      const pmra = s.pmra || 0, pmdec = s.pmdec || 0;
      const dec = s.dec - 16 * pmdec / 3.6e6, ra = (s.ra - 16 * pmra / 3.6e6 / Math.cos(s.dec * D) + 360) % 360;
      if (v < 15) {
        const t = twin(ra, dec, v, Math.hypot(pmra, pmdec) / 1000);
        if (t) { stats.twins++; if (!t.seen && Number.isFinite(t.bv) && !Number.isNaN(s.c) && s.g > 6) pairs.push([s.c, t.bv]); t.seen = true; continue; }
      }
      const b = bandOf(M);
      if (b < 0) { stats.tooBright++; continue; }
      const d = pc * LY_PER_PC;
      if (d >= BANDS[b][2] || (far && BANDS[b][2] !== FAR)) { stats.outside++; continue; }
      const p = [d * Math.cos(dec * D) * Math.cos(ra * D), d * Math.cos(dec * D) * Math.sin(ra * D), d * Math.sin(dec * D)];
      const vel = velocityOf(p, pmra, pmdec, s.rv || 0);
      kept[b].push(p[0], p[1], p[2], vel[0], vel[1], vel[2], M, c);
    }
  }
  if (pairs.length < 1000) throw new Error('too few stars shared with the base catalogue to match colours');
  const k = cubic(pairs.filter(([x, y]) => x > -0.4 && x < 3.5 && Math.abs(y - x * 0.8) < 0.6));
  const toBv = (x) => { x = Math.max(-0.4, Math.min(3, x)); return k[0] + k[1] * x + k[2] * x * x + k[3] * x ** 3; };
  console.log(stats, `colour: B-V = ${k.map((q) => q.toFixed(4)).join(' ')}`, `${pairs.length} shared of ${hygCount}`);

  const { index, counts, files } = packBands(kept, toBv);
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(out, name), bytes);
  writeFileSync(join(out, 'counts.z'), gzipSync(Buffer.from(counts.buffer), { level: 9 }));
  writeFileSync(join(out, 'index.json'), JSON.stringify(index));
  for (const b of index.bands) console.log(`${b.file}: M ${b.magMin} to ${b.magMin + b.magSpan}, ${b.stars} stars, ${(b.stars * RECORD / 1e6).toFixed(1)} MB, cubes of ${(2 * b.extent / b.cells).toFixed(0)} ly`);
  console.log(`${index.total} stars, counts ${(gzipSync(Buffer.from(counts.buffer), { level: 9 }).length / 1e3).toFixed(0)} kB`);
}
