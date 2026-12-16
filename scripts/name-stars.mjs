// Lists the brightest stars of a culture's sky with their colour, their figure and their place on its lines, for naming them.
// Usage: node scripts/name-stars.mjs data/cultures/<file>.json [count=24]
// "Figure 3/7" means the third of seven stars along a line of that figure. The star marked "home" is their sun.
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const c = JSON.parse(readFileSync(process.argv[2], 'utf8')), count = Number(process.argv[3] ?? 24), [x, y, z] = c.vantage.pos;
const buf = readFileSync(new URL('public/data/stars.bin', root));
const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const named = new Map((c.stars ?? []).map((s) => [s.star, s.name])), out = [];
for (let i = 0; i < buf.length / 20; i++) {
  const d = Math.hypot(buf.readFloatLE(i * 20) - x, buf.readFloatLE(i * 20 + 4) - y, buf.readFloatLE(i * 20 + 8) - z);
  const r = buf[i * 20 + 16], b = buf[i * 20 + 18];
  out.push({ id: meta[i * 2], d, mag: buf.readFloatLE(i * 20 + 12) + 5 * Math.log10(Math.max(d, 1e-6) / 32.6156), colour: b > r + 20 ? 'blue' : b < 150 ? 'red' : b < 195 ? 'orange' : b < 235 ? 'yellow' : 'white' });
}
out.sort((a, b) => a.mag - b.mag);
console.log('id\tmag\tcolour\tname\tfigures');
for (const s of out.slice(0, count)) {
  const places = c.constellations.flatMap((k) => k.lines.filter((l) => l.includes(s.id)).map((l) => `${k.name} ${l.indexOf(s.id) + 1}/${l.length}`));
  console.log([s.id, s.mag.toFixed(1), s.colour, named.get(s.id) ?? '-', s.d < 0.5 ? 'home' : places.join(', ') || 'no figure'].join('\t'));
}
