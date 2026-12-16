// Lists the brightest stars as seen from a point in the galaxy, for designing a sky culture there.
// Usage: node scripts/sky-from.mjs <x> <y> <z> [maxMagnitude=4.2]
// Output columns: id, name, lon (deg, 0-360), lat (deg, -90..90), apparent magnitude.
// lon/lat are the direction of the star in the app's equatorial frame; nearby lon/lat means nearby in the sky.
import { hasDeepSky, skyFrom } from './sky.mjs';

const pos = process.argv.slice(2, 5).map(Number);
if (!hasDeepSky) console.log('warning: public/data/deep is missing, so bright Gaia stars are left out');
console.log('id\tname\tlon\tlat\tmag');
for (const s of skyFrom(pos, Number(process.argv[5] ?? 4.2))) {
  const lon = ((Math.atan2(s.dir[1], s.dir[0]) * 180) / Math.PI + 360) % 360, lat = (Math.asin(s.dir[2]) * 180) / Math.PI;
  console.log(`${s.id}\t${s.name || '-'}\t${lon.toFixed(1)}\t${lat.toFixed(1)}\t${s.mag.toFixed(2)}`);
}
