// Pulls star motions out of HYG v4.1 for the stars of this app's catalogue.
//   in:  data/source/hygxyz.csv        the app's catalogue (ids and positions here are what cultures point at; never changed)
//        data/source/hygdata_v41.csv   not kept in the repository (34 MB); fetch it from
//                                      https://github.com/astronexus/HYG-Database/tree/main/hyg/CURRENT (CC BY-SA 4.0)
//   out: data/source/motion.csv        StarID, proper motion in RA and Dec (mas/yr), radial velocity (km/s)
// The newer file renumbers stars and revises distances, so stars are matched by Hipparcos number, or failing that by
// direction on the sky, and only the motion is taken.
import { readFileSync, writeFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../data/source/${name}`, import.meta.url), 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
const split = (l) => l.split(',').map((v) => v.replace(/^"|"$/g, ''));

const next = read('hygdata_v41.csv');
const col = Object.fromEntries(split(next[0]).map((c, i) => [c, i]));
const byHip = new Map(), byDir = new Map();
const cell = (x, y, z) => { const r = Math.hypot(x, y, z) || 1; return [x, y, z].map((v) => Math.round((v / r) * 20000)).join(','); }; // about 10 arcseconds
for (const l of next.slice(1)) {
  const r = split(l);
  const m = { pmra: +r[col.pmra] || 0, pmdec: +r[col.pmdec] || 0, rv: +r[col.rv] || 0, absmag: +r[col.absmag] };
  if (r[col.hip]) byHip.set(r[col.hip], m);
  byDir.set(cell(+r[col.x], +r[col.y], +r[col.z]), m);
}

const out = ['StarID,pmra,pmdec,rv'];
let viaHip = 0, viaDir = 0, none = 0;
for (const l of read('hygxyz.csv').slice(1)) {
  const r = l.split(',');
  let m = r[1].trim() ? byHip.get(r[1].trim()) : undefined;
  if (m) viaHip++;
  else {
    const near = byDir.get(cell(+r[7], +r[8], +r[9]));
    if (near && Math.abs(near.absmag - +r[4]) < 1.5) { m = near; viaDir++; }
  }
  if (!m) { none++; continue; }
  if (m.pmra || m.pmdec || m.rv) out.push(`${r[0]},${m.pmra},${m.pmdec},${m.rv}`);
}
writeFileSync(new URL('../data/source/motion.csv', import.meta.url), out.join('\n') + '\n');
console.log(`motion: ${out.length - 1} stars (${viaHip} matched by Hipparcos number, ${viaDir} by direction, ${none} without a match)`);
