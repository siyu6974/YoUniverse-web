// Packs the HYG CSV into GPU-ready binaries.
//   public/data/stars.bin  20 bytes per star: f32 x, y, z (light-years, equatorial, Sun at origin), f32 absMag, u8 r, g, b, pad
//   public/data/meta.bin   8 bytes per star: u32 catalogue id (HYG StarID), u32 Hipparcos number (0 = none)
//   public/data/names.json { count, names: { [index]: [properName, bayerFlamsteed, spectrum] } }
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const src = new URL('../data/source/hygxyz.csv', import.meta.url);
const out = new URL('../public/data/', import.meta.url);
mkdirSync(out, { recursive: true });

// B-V colour index to sRGB via an effective-temperature blackbody approximation.
export function bvToRgb(bv) {
  if (!Number.isFinite(bv)) bv = 0.6;
  bv = Math.min(2.0, Math.max(-0.4, bv));
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)) / 100;
  let r, g, b;
  if (t <= 66) r = 255; else r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
  if (t <= 66) g = 99.4708025861 * Math.log(t) - 161.1195681661; else g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (v) => Math.round(Math.min(255, Math.max(0, v)));
  // Lift the saturation floor a little so faint red stars are not muddy.
  return [c(r), c(g), c(b)];
}

const lines = readFileSync(src, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim().length);
const rows = lines.slice(1).map((l) => l.split(','));
const n = rows.length;
const stars = new DataView(new ArrayBuffer(n * 20));
const meta = new Uint32Array(n * 2);
const names = {};
rows.forEach((r, i) => {
  const o = i * 20;
  stars.setFloat32(o, parseFloat(r[7]), true);
  stars.setFloat32(o + 4, parseFloat(r[8]), true);
  stars.setFloat32(o + 8, parseFloat(r[9]), true);
  stars.setFloat32(o + 12, parseFloat(r[4]), true);
  const [cr, cg, cb] = bvToRgb(parseFloat(r[6]));
  stars.setUint8(o + 16, cr); stars.setUint8(o + 17, cg); stars.setUint8(o + 18, cb);
  meta[i * 2] = parseInt(r[0], 10);
  meta[i * 2 + 1] = parseInt(r[1], 10) || 0;
  const proper = r[3].trim(), bayer = r[2].trim().replace(/\s+/g, ' ');
  if (proper || bayer) names[i] = [proper, bayer, r[5].trim()];
});
writeFileSync(new URL('stars.bin', out), Buffer.from(stars.buffer));
writeFileSync(new URL('meta.bin', out), Buffer.from(meta.buffer));
writeFileSync(new URL('names.json', out), JSON.stringify({ count: n, names }));
console.log(`catalogue: ${n} stars, ${(n * 20 / 1e6).toFixed(2)} MB`);
