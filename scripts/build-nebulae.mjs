// Draws the shapes of the nebulae (scripts/nebula-shapes.mjs) into one picture for the app.
//   node scripts/build-nebulae.mjs <output.ppm>
// Then turn it into public/data/nebulae.jpg with any image tool (on a Mac: sips -s format jpeg -s formatOptions 94 in --out out).
// Eight tiles in a row. Each nebula has its colours (stored as their square root) in one tile, and below it one with the dust in red,
// how far back the gas lies in green and how deep it is in blue.
import { writeFileSync } from 'node:fs';
import { clamp, SHAPES } from './nebula-shapes.mjs';

const SIZE = 256, COLUMNS = 8, list = Object.values(SHAPES), w = SIZE * COLUMNS, h = Math.ceil(list.length / COLUMNS) * SIZE * 2;
const data = Buffer.alloc(w * h * 3);
list.forEach((shape, n) => {
  const left = (n % COLUMNS) * SIZE, top = Math.floor(n / COLUMNS) * SIZE * 2;
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const x = ((i + 0.5) / SIZE) * 2 - 1, y = 1 - ((j + 0.5) / SIZE) * 2, { rgb, dust, z, deep } = shape(x, y);
    // Nothing reaches the edge of the ball the app draws.
    const r = Math.hypot(x, y), t = clamp((0.98 - r) / 0.18), fade = t * t * (3 - 2 * t), put = (row, values) => values.forEach((v, c) => { data[((top + row + j) * w + left + i) * 3 + c] = Math.round(255 * clamp(v)); });
    put(0, rgb.map((v) => Math.sqrt(Math.min(1, (v * fade) / 1.6))));
    const room = 0.95 * Math.sqrt(Math.max(0, 1 - r * r));
    put(SIZE, [clamp(dust) * fade, 0.5 + 0.5 * clamp(z, -room, room), deep]);
  }
});
writeFileSync(process.argv[2], Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), data]));
