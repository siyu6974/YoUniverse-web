// Lists the brightest stars as seen from a point in the galaxy, for designing a sky culture there.
// Usage: node scripts/sky-from.mjs <x> <y> <z> [maxMagnitude=4.2]
// Output columns: id, name, lon (deg, 0-360), lat (deg, -90..90), apparent magnitude.
// lon/lat are the direction of the star in the app's equatorial frame; nearby lon/lat means nearby in the sky.
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const [x, y, z] = process.argv.slice(2, 5).map(Number);
const maxMag = Number(process.argv[5] ?? 4.2);
const buf = readFileSync(new URL('public/data/stars.bin', root));
const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const names = JSON.parse(readFileSync(new URL('public/data/names.json', root), 'utf8')).names;
const n = buf.length / 20, out = [];
for (let i = 0; i < n; i++) {
  const dx = buf.readFloatLE(i * 20) - x, dy = buf.readFloatLE(i * 20 + 4) - y, dz = buf.readFloatLE(i * 20 + 8) - z;
  const d = Math.hypot(dx, dy, dz);
  const mag = buf.readFloatLE(i * 20 + 12) + 5 * Math.log10(Math.max(d, 1e-6) / 32.6156);
  if (mag > maxMag) continue;
  const lon = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, lat = (Math.asin(dz / d) * 180) / Math.PI;
  const nm = names[i];
  out.push({ id: meta[i * 2], name: nm?.[0] || nm?.[1] || (meta[i * 2 + 1] ? `HIP ${meta[i * 2 + 1]}` : `HYG ${meta[i * 2]}`), lon, lat, mag });
}
out.sort((a, b) => a.mag - b.mag);
console.log('id\tname\tlon\tlat\tmag');
for (const s of out) console.log(`${s.id}\t${s.name}\t${s.lon.toFixed(1)}\t${s.lat.toFixed(1)}\t${s.mag.toFixed(2)}`);
