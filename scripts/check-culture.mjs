// Validates a hand-written culture file in data/cultures/ against the catalogue.
// Usage: node scripts/check-culture.mjs data/cultures/<file>.json
import { existsSync, readFileSync } from 'node:fs';
import { hasDeepSky, skyFrom } from './sky.mjs';

const file = process.argv[2];
const c = JSON.parse(readFileSync(file, 'utf8'));
const errors = [], warn = [];
const need = (cond, msg) => { if (!cond) errors.push(msg); };
need(c.format === 'youniverse-culture' && c.v === 1, 'format must be "youniverse-culture" with v: 1');
need(typeof c.id === 'string' && /^[a-z0-9-]+$/.test(c.id), 'id must be lowercase letters, digits and dashes');
need(typeof c.name === 'string' && c.name.length > 0, 'name is required');
need(Array.isArray(c.vantage?.pos) && c.vantage.pos.length === 3, 'vantage.pos must be [x, y, z]');
need(Array.isArray(c.constellations) && c.constellations.length > 0, 'constellations are required');
if (c.origin === 'ai') need(/AI-generated/.test(c.description ?? ''), 'AI cultures must say "AI-generated" in the description');
const mentioned = [...(c.constellations ?? []).flatMap((k) => (k.lines ?? []).flat()), ...(c.stars ?? []).map((s) => s.star)];
const sky = skyFrom(c.vantage?.pos ?? [0, 0, 0], 3, mentioned), seen = new Map(sky.map((s) => [s.id, s]));
const view = (id) => seen.get(id) ?? null;
/** A Gaia star cannot be looked up without the files: that is a warning, not an error. */
const unknown = (id, who) => (!hasDeepSky && id >= 1_000_000 ? warn : errors).push(`${who}: unknown star id ${id}`);
if (!hasDeepSky) warn.push('public/data/deep is missing, so bright Gaia stars are not checked');
const used = new Map();
for (const k of c.constellations ?? []) {
  need(typeof k.id === 'string' && typeof k.name === 'string', `figure needs id and name: ${JSON.stringify(k).slice(0, 60)}`);
  need(typeof k.story === 'string' && k.story.length >= 40, `${k.name}: story is missing or too short`);
  let segs = 0;
  for (const poly of k.lines ?? []) {
    for (let j = 0; j < poly.length; j++) {
      const a = view(poly[j]);
      if (!a) { unknown(poly[j], k.name); continue; }
      if (a.mag > 5.2) warn.push(`${k.name}: star ${poly[j]} is faint from here (mag ${a.mag.toFixed(1)})`);
      if (used.has(poly[j]) && used.get(poly[j]) !== k.name) warn.push(`${k.name}: star ${poly[j]} is also used by ${used.get(poly[j])}`);
      used.set(poly[j], k.name);
      if (j === 0) continue;
      const b = view(poly[j - 1]);
      if (!b) continue;
      segs++;
      const ang = (Math.acos(Math.min(1, a.dir[0] * b.dir[0] + a.dir[1] * b.dir[1] + a.dir[2] * b.dir[2])) * 180) / Math.PI;
      if (ang > 30) errors.push(`${k.name}: line ${poly[j - 1]} to ${poly[j]} spans ${ang.toFixed(0)} degrees (max 30)`);
    }
  }
  need(segs >= 1, `${k.name}: needs at least one line`);
}
if (c.origin === 'ai') need((c.stars?.length ?? 0) >= 12, 'AI cultures name at least 12 of their stars (see STYLE.md)');
const named = new Set(), titles = new Set();
for (const s of c.stars ?? []) {
  if (!view(s.star)) unknown(s.star, s.name);
  need(typeof s.name === 'string' && s.name.length > 0 && s.name.length <= 60, `star ${s.star}: needs a name of at most 60 letters`);
  need(typeof s.note === 'string' && s.note.length > 0 && s.note.length <= 300, `${s.name}: needs a note of at most 300 letters`);
  need(!named.has(s.star), `${s.name}: star ${s.star} is named twice`);
  need(!titles.has(s.name), `${s.name}: the name is used twice`);
  named.add(s.star); titles.add(s.name);
}
if (c.origin === 'ai') {
  const bright = sky.slice(0, 10).map((s) => [s.id, s.mag]);
  for (const [id, mag] of bright) need(named.has(id), `star ${id} (magnitude ${mag.toFixed(1)}) is one of the ten brightest from here and has no name`);
}
// The rules for the shapes of generated skies (STYLE.md, "Rules for a generated sky"). The cultures listed here were made before them.
const TO_REDO = ['ai-canopy-tellers', 'ai-glass-caravan', 'ai-high-pasture', 'ai-under-ice-choir'];
if (c.origin === 'ai') {
  const rule = (cond, msg) => { if (!cond) (TO_REDO.includes(c.id) ? warn : errors).push(msg); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const parts = [];
  for (const [n, k] of (c.constellations ?? []).entries()) {
    const ids = [...new Set((k.lines ?? []).flat())], seenHere = ids.map(view).filter(Boolean), mags = seenHere.map((s) => s.mag).sort((a, b) => a - b);
    // Stars closer together than a twelfth of a degree look like one.
    const apart = seenHere.filter((s, i) => !seenHere.slice(0, i).some((t) => dot(s.dir, t.dir) > Math.cos(Math.PI / 2160)));
    rule(ids.length - seenHere.length + apart.length >= 3, `${k.name}: has fewer than three stars to the eye`);
    const stars = new Set(ids), art = k.artwork;
    rule(art, `${k.name}: has no artwork`);
    if (art) need(existsSync(new URL(`../public/${art.src}`, import.meta.url)) && art.anchors?.length === 3 && art.anchors.every((a) => stars.has(a.star)), `${k.name}: its artwork needs an existing file and three anchors on stars of the figure`);
    for (const l of k.lines ?? []) for (let j = 1; j < l.length; j++) if (view(l[j]) && view(l[j - 1])) parts.push([n, view(l[j - 1]).dir, view(l[j]).dir]);
    if (!hasDeepSky && ids.some((id) => !view(id))) continue; // some of its stars cannot be looked up here
    rule(mags[0] <= 3, `${k.name}: its brightest star is only magnitude ${mags[0]?.toFixed(1)} (needs one of 3.0 or brighter)`);
    rule(mags[Math.floor(mags.length / 2)] <= 3.6, `${k.name}: is mostly faint stars`);
  }
  // Two short arcs cross where the ends of each lie on either side of the other.
  const crossed = new Set();
  for (const [n, a, b] of parts) for (const [m, p, q] of parts) {
    if (n >= m) continue;
    const u = cross(a, b), v = cross(p, q);
    if (dot(u, p) * dot(u, q) < -1e-12 && dot(v, a) * dot(v, b) < -1e-12 && dot(a, p) > 0) crossed.add(`${c.constellations[n].name} crosses ${c.constellations[m].name}`);
  }
  for (const x of crossed) rule(false, x);
  const away = sky.filter((s) => s.d >= 0.5), first = away.filter((s) => s.mag < 1.8), second = away.filter((s) => s.mag < 2.5), free = (s) => !used.has(s.id);
  for (const s of first.filter(free)) rule(false, `star ${s.id} (magnitude ${s.mag.toFixed(1)}) is in no figure; every star brighter than 1.8 must be`);
  const share = 1 - second.filter(free).length / second.length;
  rule(share >= 0.85, `only ${Math.round(share * 100)}% of the stars brighter than 2.5 are in a figure (needs 85%)`);
}
for (const w of warn) console.log('warning: ' + w);
for (const e of errors) console.log('ERROR: ' + e);
console.log(errors.length ? `${file}: ${errors.length} error(s)` : `${file}: OK, ${c.constellations.length} figures`);
process.exit(errors.length ? 1 : 0);
