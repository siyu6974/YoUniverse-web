// Counts the stars a naked eye would see at places along the plane of the Milky Way, with and without the deep sky,
// and prints the two tables for src/edge.ts.
//   node scripts/measure-edge.mjs <folder with the packed deep sky>
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { cubesOf, RECORD } from './build-deep-sky.mjs';

const dir = process.argv[2], NAKED = 6.3, TEN_PC = 32.61563777;
const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')), raw = gunzipSync(readFileSync(join(dir, 'counts.z')));
const counts = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
const base = new Float32Array(new Uint8Array(readFileSync(new URL('../public/data/stars.bin', import.meta.url))).buffer);

// Places: 24 directions around the galactic plane at each distance.
const D = Math.PI / 180, dirOf = (ra, dec) => [Math.cos(dec * D) * Math.cos(ra * D), Math.cos(dec * D) * Math.sin(ra * D), Math.sin(dec * D)];
const centre = dirOf(266.405, -28.936), pole = dirOf(192.859, 27.128);
const east = [pole[1] * centre[2] - pole[2] * centre[1], pole[2] * centre[0] - pole[0] * centre[2], pole[0] * centre[1] - pole[1] * centre[0]];
const DISTANCES = [0, 200, 400, 700, 1000, 1500, 2000, 2500, 3000, 3300, 3700, 4500, 6000, 10000], WAYS = 24;
const places = DISTANCES.flatMap((d) => Array.from({ length: WAYS }, (_, w) => centre.map((c, k) => d * (c * Math.cos(w * 15 * D) + east[k] * Math.sin(w * 15 * D)))));
const known = new Float64Array(places.length), more = new Float64Array(places.length);
function tally(into, x, y, z, reach) {
  for (let i = 0; i < places.length; i++) {
    const p = places[i], a = x - p[0], b = y - p[1], c = z - p[2], d2 = a * a + b * b + c * c;
    if (d2 < reach * reach && d2 > 1e-6) into[i]++;
  }
}
const reachOf = (mag) => TEN_PC * 10 ** ((NAKED - mag) / 5);
for (let o = 0; o < base.length; o += 5) tally(known, base[o], base[o + 1], base[o + 2], reachOf(base[o + 3]));
let at = 0;
for (const b of index.bands) {
  const f = readFileSync(join(dir, b.file)), size = 2 * b.extent / b.cells;
  let o = 0;
  for (const c of cubesOf(b.cells)) for (let n = counts[at++]; n > 0; n--, o += RECORD) {
    const p = c.map((v, k) => (v + (f.readUInt16LE(o + 2 * k) + 0.5) / 65536) * size - b.extent);
    tally(more, p[0], p[1], p[2], reachOf(b.magMin + (f[o + 9] + 0.5) / 256 * b.magSpan));
  }
}
const mean = (a, i) => a.slice(i * WAYS, (i + 1) * WAYS).reduce((s, v) => s + v, 0) / WAYS;
const here = mean(known, 0) + mean(more, 0);
const table = (count) => DISTANCES.map((d, i) => [d, +Math.min(1, count(i) / here).toFixed(2)]);
console.log('DEEP', JSON.stringify(table((i) => mean(known, i) + mean(more, i))));
console.log('BASE', JSON.stringify(table((i) => mean(known, i))));
DISTANCES.forEach((d, i) => { const v = [...known.slice(i * WAYS, (i + 1) * WAYS)].map((k, w) => k + more[i * WAYS + w]).sort((a, b) => a - b); console.log(`${d} ly: ${mean(known, i).toFixed(0)} known, ${(mean(known, i) + mean(more, i)).toFixed(0)} with the deep sky (${v[0]} to ${v[WAYS - 1]})`); });
