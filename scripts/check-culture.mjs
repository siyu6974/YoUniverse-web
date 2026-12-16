// Validates a hand-written culture file in data/cultures/ against the catalogue.
// Usage: node scripts/check-culture.mjs data/cultures/<file>.json
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const file = process.argv[2];
const c = JSON.parse(readFileSync(file, 'utf8'));
const buf = readFileSync(new URL('public/data/stars.bin', root));
const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const index = new Map();
for (let i = 0; i < meta.length / 2; i++) index.set(meta[i * 2], i);
const errors = [], warn = [];
const need = (cond, msg) => { if (!cond) errors.push(msg); };
need(c.format === 'youniverse-culture' && c.v === 1, 'format must be "youniverse-culture" with v: 1');
need(typeof c.id === 'string' && /^[a-z0-9-]+$/.test(c.id), 'id must be lowercase letters, digits and dashes');
need(typeof c.name === 'string' && c.name.length > 0, 'name is required');
need(Array.isArray(c.vantage?.pos) && c.vantage.pos.length === 3, 'vantage.pos must be [x, y, z]');
need(Array.isArray(c.constellations) && c.constellations.length > 0, 'constellations are required');
if (c.origin === 'ai') need(/AI-generated/.test(c.description ?? ''), 'AI cultures must say "AI-generated" in the description');
const [ox, oy, oz] = c.vantage?.pos ?? [0, 0, 0];
const view = (id) => {
  const i = index.get(id);
  if (i === undefined) return null;
  const dx = buf.readFloatLE(i * 20) - ox, dy = buf.readFloatLE(i * 20 + 4) - oy, dz = buf.readFloatLE(i * 20 + 8) - oz;
  const d = Math.hypot(dx, dy, dz);
  return { dir: [dx / d, dy / d, dz / d], mag: buf.readFloatLE(i * 20 + 12) + 5 * Math.log10(d / 32.6156) };
};
const used = new Map();
for (const k of c.constellations ?? []) {
  need(typeof k.id === 'string' && typeof k.name === 'string', `figure needs id and name: ${JSON.stringify(k).slice(0, 60)}`);
  need(typeof k.story === 'string' && k.story.length >= 40, `${k.name}: story is missing or too short`);
  let segs = 0;
  for (const poly of k.lines ?? []) {
    for (let j = 0; j < poly.length; j++) {
      const a = view(poly[j]);
      if (!a) { errors.push(`${k.name}: unknown star id ${poly[j]}`); continue; }
      if (a.mag > 5.2) warn.push(`${k.name}: star ${poly[j]} is faint from here (mag ${a.mag.toFixed(1)})`);
      if (used.has(poly[j]) && used.get(poly[j]) !== k.name) warn.push(`${k.name}: star ${poly[j]} is also used by ${used.get(poly[j])}`);
      used.set(poly[j], k.name);
      if (j === 0) continue;
      const b = view(poly[j - 1]);
      if (!b) continue;
      segs++;
      const ang = (Math.acos(Math.min(1, a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] + a.dir[2] * b.dir[2])) * 180) / Math.PI;
      if (ang > 25) errors.push(`${k.name}: line ${poly[j - 1]} to ${poly[j]} spans ${ang.toFixed(0)} degrees (max 25)`);
    }
  }
  need(segs >= 1, `${k.name}: needs at least one line`);
}
if (c.origin === 'ai') need((c.stars?.length ?? 0) >= 12, 'AI cultures name at least 12 of their stars (see STYLE.md)');
const named = new Set(), titles = new Set();
for (const s of c.stars ?? []) {
  const a = view(s.star);
  need(a, `${s.name}: unknown star id ${s.star}`);
  need(typeof s.name === 'string' && s.name.length > 0 && s.name.length <= 60, `star ${s.star}: needs a name of at most 60 letters`);
  need(typeof s.note === 'string' && s.note.length > 0 && s.note.length <= 300, `${s.name}: needs a note of at most 300 letters`);
  need(!named.has(s.star), `${s.name}: star ${s.star} is named twice`);
  need(!titles.has(s.name), `${s.name}: the name is used twice`);
  named.add(s.star); titles.add(s.name);
}
if (c.origin === 'ai') {
  const bright = [...index.keys()].map((id) => [id, view(id).mag]).sort((a, b) => a[1] - b[1]).slice(0, 10);
  for (const [id, mag] of bright) need(named.has(id), `star ${id} (magnitude ${mag.toFixed(1)}) is one of the ten brightest from here and has no name`);
}
for (const w of warn) console.log('warning: ' + w);
for (const e of errors) console.log('ERROR: ' + e);
console.log(errors.length ? `${file}: ${errors.length} error(s)` : `${file}: OK, ${c.constellations.length} figures`);
process.exit(errors.length ? 1 : 0);
