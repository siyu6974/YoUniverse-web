// Lists the brightest stars of a culture's sky with their colour, their figure and their place on its lines, for naming them.
// Usage: node scripts/name-stars.mjs data/cultures/<file>.json [count=24]
// "Figure 3/7" means the third of seven stars along a line of that figure. The star marked "home" is their sun.
import { readFileSync } from 'node:fs';
import { hasDeepSky, skyFrom } from './sky.mjs';

const c = JSON.parse(readFileSync(process.argv[2], 'utf8')), count = Number(process.argv[3] ?? 24);
const named = new Map((c.stars ?? []).map((s) => [s.star, s.name]));
if (!hasDeepSky) console.log('warning: public/data/deep is missing, so bright Gaia stars are left out');
console.log('id\tmag\tcolour\tcatalogue\tname\tfigures');
for (const s of skyFrom(c.vantage.pos, 5).slice(0, count)) {
  const places = c.constellations.flatMap((k) => k.lines.filter((l) => l.includes(s.id)).map((l) => `${k.name} ${l.indexOf(s.id) + 1}/${l.length}`));
  console.log([s.id, s.mag.toFixed(1), s.colour, s.name || '-', named.get(s.id) ?? '-', s.d < 0.5 ? 'home' : places.join(', ') || 'no figure'].join('\t'));
}
