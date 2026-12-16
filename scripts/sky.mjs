// The stars seen from a place, for the scripts that make and check sky cultures: the base catalogue and, when the packed files are in
// public/data/deep, the Gaia stars too. Without them bright stars are missing, the more so the farther the place is from the Sun.
import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { cubesOf, RECORD } from './build-deep-sky.mjs';

const data = new URL('../public/data/', import.meta.url), deep = new URL('deep/', data);
/** False on machines without the packed files, such as the one that runs the checks on GitHub; NO_DEEP=1 pretends so. */
export const hasDeepSky = !process.env.NO_DEEP && existsSync(new URL('index.json', deep));
const colourOf = (r, g, b) => (b > r + 20 ? 'blue' : b < 150 ? 'red' : b < 195 ? 'orange' : b < 235 ? 'yellow' : 'white');

/** Stars brighter than `maxMag` from `pos`, brightest first, and any of `keep` (star ids) however faint: { id, name, mag, d, dir, colour }. */
export function skyFrom(pos, maxMag, keep = []) {
  const out = [], wanted = new Set(keep);
  const add = (id, x, y, z, abs, rgb, name) => {
    const dx = x - pos[0], dy = y - pos[1], dz = z - pos[2], d = Math.hypot(dx, dy, dz), mag = abs + 5 * Math.log10(Math.max(d, 1e-6) / 32.6156);
    if (mag <= maxMag || wanted.has(id)) out.push({ id, name: name?.() ?? '', mag, d, dir: [dx / d, dy / d, dz / d], colour: colourOf(...rgb) });
  };
  const buf = readFileSync(new URL('stars.bin', data)), meta = new Uint32Array(readFileSync(new URL('meta.bin', data)).buffer.slice(0));
  const names = JSON.parse(readFileSync(new URL('names.json', data), 'utf8')).names;
  for (let i = 0, o = 0; o < buf.length; i++, o += 20) {
    add(meta[i * 2], buf.readFloatLE(o), buf.readFloatLE(o + 4), buf.readFloatLE(o + 8), buf.readFloatLE(o + 12), [buf[o + 16], buf[o + 17], buf[o + 18]],
      () => names[i]?.[0] || names[i]?.[1] || (meta[i * 2 + 1] ? `HIP ${meta[i * 2 + 1]}` : ''));
  }
  if (hasDeepSky) {
    const index = JSON.parse(readFileSync(new URL('index.json', deep), 'utf8')), raw = gunzipSync(readFileSync(new URL('counts.z', deep)));
    const counts = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    let id = index.first, at = 0;
    for (const b of index.bands) {
      const f = readFileSync(new URL(b.file, deep)), size = (2 * b.extent) / b.cells;
      // From beyond this distance even the band's brightest star is too faint.
      const reach = 32.6156 * 10 ** ((maxMag - b.magMin) / 5) + size * 0.87;
      let o = 0;
      for (const c of cubesOf(b.cells)) {
        const n = counts[at++], near = Math.hypot(...c.map((v, k) => (v + 0.5) * size - b.extent - pos[k])) <= reach;
        for (let i = 0; i < n; i++, o += RECORD, id++) {
          if (!near && !wanted.has(id)) continue;
          const p = c.map((v, k) => (v + (f.readUInt16LE(o + 2 * k) + 0.5) / 65536) * size - b.extent);
          add(id, p[0], p[1], p[2], b.magMin + ((f[o + 9] + 0.5) / 256) * b.magSpan, index.colours[f[o + 10]]);
        }
      }
    }
  }
  return out.sort((a, b) => a.mag - b.mag);
}
