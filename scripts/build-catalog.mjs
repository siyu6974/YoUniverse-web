// Packs the HYG CSV into GPU-ready binaries.
//   public/data/stars.bin  20 bytes per star: f32 x, y, z (light-years, equatorial, Sun at origin), f32 absMag, u8 r, g, b, pad
//   public/data/meta.bin   8 bytes per star: u32 catalogue id (HYG StarID), u32 Hipparcos number (0 = none)
//   public/data/motion.bin 12 bytes per star: f32 vx, vy, vz (light-years per year, same axes). Fetched only when time is moved.
//   public/data/names.json { count, names: { [index]: [properName, bayerFlamsteed, spectrum] } }
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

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

const MAS = Math.PI / 180 / 3600 / 1000, KM_S = 1 / 299792.458; // to radians, and to light-years per year

/** Velocity in light-years per year of a star at `p` (light-years) from its proper motion (mas/yr, RA already times cos Dec) and radial velocity (km/s). */
export function velocityOf(p, pmra, pmdec, rv) {
  const r = Math.hypot(p[0], p[1], p[2]);
  if (!(r > 0)) return [0, 0, 0];
  const ra = Math.atan2(p[1], p[0]), dec = Math.asin(p[2] / r);
  const east = [-Math.sin(ra), Math.cos(ra), 0];
  const north = [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)];
  return [0, 1, 2].map((k) => r * MAS * (pmra * east[k] + pmdec * north[k]) + rv * KM_S * (p[k] / r));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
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
// Motions come from data/source/motion.csv (see scripts/extract-motion.mjs). Stars without an entry stay where they are.
const moving = new Map(readFileSync(new URL('../data/source/motion.csv', import.meta.url), 'utf8').split(/\r?\n/).slice(1).filter(Boolean).map((l) => { const [id, ...v] = l.split(',').map(Number); return [id, v]; }));
const motion = new Float32Array(n * 3);
rows.forEach((r, i) => {
  const m = moving.get(parseInt(r[0], 10));
  if (!m) return;
  // A star whose distance is a placeholder or a bad parallax gets an absurd speed from an ordinary drift across the sky,
  // and would streak past anyone not standing at the Sun. Past 30,000 light-years or 1,000 km/s the star stays put.
  const p = [+r[7], +r[8], +r[9]], v = velocityOf(p, m[0], m[1], m[2]);
  if (Math.hypot(...p) < 30000 && Math.hypot(...v) < 1000 * KM_S) motion.set(v, i * 3);
});
writeFileSync(new URL('motion.bin', out), Buffer.from(motion.buffer));
writeFileSync(new URL('names.json', out), JSON.stringify({ count: n, names }));
console.log(`catalogue: ${n} stars, ${(n * 20 / 1e6).toFixed(2)} MB`);
}
