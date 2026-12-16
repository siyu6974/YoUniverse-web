// Makes the picture of the Milky Way's glow, as seen from the Sun, from the light of all the stars Gaia measured.
//   node scripts/build-milky-way.mjs <folder from fetch-gaia-light.mjs> <output.ppm>
// Then turn it into public/data/milky-way.jpg with any image tool (on a Mac: sips -s format jpeg -s formatOptions 90 in --out out).
// The picture covers the whole sky in galactic coordinates: the centre of the galaxy in the middle, its north pole at the top,
// longitude growing to the left. Colours are stored as their square root.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const D = Math.PI / 180, SIDE = 256;
const dir = (ra, de) => [Math.cos(de * D) * Math.cos(ra * D), Math.cos(de * D) * Math.sin(ra * D), Math.sin(de * D)];
const C = dir(266.405, -28.936), P = dir(192.859, 27.128), E = [P[1] * C[2] - P[2] * C[1], P[2] * C[0] - P[0] * C[2], P[0] * C[1] - P[1] * C[0]];

/** The patch of sky (HEALPix, nested order, 256 to a side) that a direction falls in. */
export function patchOf([x, y, z]) {
  const tt = ((Math.atan2(y, x) / (Math.PI / 2)) % 4 + 4) % 4, za = Math.abs(z);
  let face, ix, iy;
  if (za <= 2 / 3) {
    const a = SIDE * (.5 + tt), b = SIDE * z * .75, jp = Math.floor(a - b), jm = Math.floor(a + b), p = Math.floor(jp / SIDE), m = Math.floor(jm / SIDE);
    face = p === m ? (p & 3) + 4 : p < m ? p & 3 : (m & 3) + 8;
    ix = jm & (SIDE - 1); iy = SIDE - 1 - (jp & (SIDE - 1));
  } else {
    const n = Math.min(3, Math.floor(tt)), tp = tt - n, r = SIDE * Math.sqrt(3 * (1 - za));
    const jp = Math.min(SIDE - 1, Math.floor(tp * r)), jm = Math.min(SIDE - 1, Math.floor((1 - tp) * r));
    [face, ix, iy] = z >= 0 ? [n, SIDE - 1 - jm, SIDE - 1 - jp] : [n + 8, jp, jm];
  }
  let i = face * SIDE * SIDE;
  for (let b = 0; b < 8; b++) i += ((ix >> b & 1) << 2 * b) + ((iy >> b & 1) << 2 * b + 1);
  return i;
}

function main([src, out]) {
  const w = 2048, h = 1024, N = 12 * SIDE * SIDE;
  /** Light level below which glow sinks into black, as it does for the eye; how much colour is kept; blur in degrees. */
  const FLOOR = 0.07, COLOUR = 0.75, BLUR = 0.16;
  const light = [0, 1, 2].map(() => new Float64Array(N));
  let rows = 0;
  for (const f of readdirSync(src).filter((f) => f.endsWith('.csv'))) for (const line of readFileSync(`${src}/${f}`, 'utf8').trim().split('\n').slice(1)) {
    const [px, , g, bp, rp] = line.split(',').map(Number);
    // Colour from the blue and red light, with the Sun (BP-RP 0.82) as white.
    const c = bp && rp ? Math.max(-.3, Math.min(3.5, -2.5 * Math.log10(bp / rp) + .59)) - .82 : 0;
    light[0][px] = g * 10 ** (.16 * c); light[1][px] = g; light[2][px] = g * 10 ** (-.24 * c); rows++;
  }
  if (rows !== N) { console.error(`Only ${rows} of ${N} patches are there. Run fetch-gaia-light.mjs again.`); process.exit(1); }

  const sky = [0, 1, 2].map(() => new Float64Array(w * h)), SUB = 3;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let s = 0; s < SUB * SUB; s++) {
    const b = (90 - (y + (Math.floor(s / SUB) + .5) / SUB) / h * 180) * D, l = (180 - (x + (s % SUB + .5) / SUB) / w * 360) * D;
    const g = [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)], p = patchOf([0, 1, 2].map((k) => g[0] * C[k] + g[1] * E[k] + g[2] * P[k]));
    for (let c = 0; c < 3; c++) sky[c][y * w + x] += light[c][p] / (SUB * SUB);
  }
  const soft = sky.map((c) => blur(c, w, h, BLUR));
  const bright = [...soft[1]].sort((a, b) => a - b)[Math.floor(w * h * .998)], px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const rgb = soft.map((c) => c[i] / bright), grey = rgb[1], keep = grey ** 2 / (grey ** 2 + FLOOR ** 2);
    const tint = rgb.map((v) => Math.max(0, grey + (v - grey) * COLOUR)), top = Math.max(...tint);
    // The bright middle is held back by its strongest colour, so no colour reaches the limit before the others and tints it.
    tint.forEach((v, c) => { px[i * 3 + c] = Math.min(255, Math.round(255 * Math.sqrt(v * keep / (1 + .85 * top)))); });
  }
  writeFileSync(out, Buffer.concat([Buffer.from(`P6 ${w} ${h} 255\n`), px]));
}

/** Blur of `deg` degrees on the sphere: wider along longitude near the poles. */
function blur(a, w, h, deg) {
  const t = new Float64Array(w * h), r = new Float64Array(w * h), latitude = (y) => 90 - (y + .5) / h * 180;
  const kernel = (s) => { const n = Math.ceil(s * 2.5), k = Array.from({ length: 2 * n + 1 }, (_, j) => Math.exp(-((j - n) ** 2) / 2 / s / s)), all = k.reduce((p, v) => p + v); return k.map((v) => v / all); };
  for (let y = 0; y < h; y++) {
    const k = kernel(Math.min(w / 16, deg / (360 / w) / Math.max(.02, Math.cos(latitude(y) * D)))), n = k.length >> 1;
    for (let x = 0; x < w; x++) { let v = 0; for (let j = -n; j <= n; j++) v += a[y * w + ((x + j) % w + w) % w] * k[j + n]; t[y * w + x] = v; }
  }
  const k = kernel(deg / (180 / h)), n = k.length >> 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let j = -n; j <= n; j++) v += t[Math.max(0, Math.min(h - 1, y + j)) * w + x] * k[j + n];
    r[y * w + x] = v;
  }
  return r;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main(process.argv.slice(2));
