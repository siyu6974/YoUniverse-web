// Proposes constellation shapes for a point in the galaxy, the way people find them: look at a patch of sky,
// join its brightest stars, and only then ask what it looks like. Naming and artwork come afterwards.
//
//   node scripts/propose-figures.mjs <x> <y> <z> [options]
//     --approach patch|wide|tiny|regions   how patches of sky are chosen (default patch)
//     --count N        how many candidates (default 12)
//     --seed N         change it for a different set (default 1)
//     --avoid file     a culture JSON whose stars are already taken; they are left out
//     --maxmag M       faintest star to use (default 4.8; wide uses 3.0, tiny 4.2)
//     --sheet out.png  also render the candidates as a numbered contact sheet to look at
//
// Approaches:
//   patch    a random patch of random size (about 4 to 40 degrees across); its brightest stars are joined
//   wide     a very large patch using only the brightest stars: big asterisms that span a quarter of the sky
//   tiny     pairs and triples of close bright stars
//   regions  the sky split into even cells, one candidate per cell: guarantees coverage
// Each candidate is joined as a chain, a branching tree or a shape with a closed loop, chosen at random in
// roughly the proportions found in Earth's sky cultures (see data/cultures/STYLE.md).
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const [x, y, z] = args.slice(0, 3).map(Number);
if (![x, y, z].every(Number.isFinite)) { console.error('usage: node scripts/propose-figures.mjs <x> <y> <z> [--approach patch|wide|tiny|regions] [--count N] [--seed N] [--avoid culture.json] [--sheet out.png]'); process.exit(1); }
const approach = opt('approach', 'patch'), count = Number(opt('count', 12));
const maxMag = Number(opt('maxmag', approach === 'wide' ? 3.0 : approach === 'tiny' ? 4.2 : 4.8));
let seed = Number(opt('seed', 1)) * 2654435761 >>> 0 || 1;
const rnd = () => { seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0; return seed / 4294967296; };
const between = (a, b) => a + (b - a) * rnd();

const buf = readFileSync(new URL('public/data/stars.bin', root));
const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const names = JSON.parse(readFileSync(new URL('public/data/names.json', root), 'utf8')).names;
const taken = new Set();
if (opt('avoid')) for (const k of JSON.parse(readFileSync(opt('avoid'), 'utf8')).constellations ?? []) for (const id of k.lines.flat()) taken.add(id);

const stars = [];
for (let i = 0; i < buf.length / 20; i++) {
  const dx = buf.readFloatLE(i * 20) - x, dy = buf.readFloatLE(i * 20 + 4) - y, dz = buf.readFloatLE(i * 20 + 8) - z;
  const d = Math.hypot(dx, dy, dz);
  const mag = buf.readFloatLE(i * 20 + 12) + 5 * Math.log10(Math.max(d, 1e-6) / 32.6156);
  if (mag > maxMag || d < 0.5 || taken.has(meta[i * 2])) continue; // d < 0.5: the home star itself
  const nm = names[i];
  stars.push({ id: meta[i * 2], name: nm?.[0] || nm?.[1] || '', dir: [dx / d, dy / d, dz / d], mag });
}
stars.sort((a, b) => a.mag - b.mag);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ang = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;
const randomDir = () => { const u = between(-1, 1), t = between(0, Math.PI * 2), s = Math.sqrt(1 - u * u); return [s * Math.cos(t), s * Math.sin(t), u]; };

// ---- joining a set of stars ----
function mst(set) {
  const inTree = [0], edges = [];
  while (inTree.length < set.length) {
    let best = null;
    for (const a of inTree) for (let b = 0; b < set.length; b++) {
      if (inTree.includes(b)) continue;
      const d = ang(set[a].dir, set[b].dir);
      if (!best || d < best.d) best = { a, b, d };
    }
    inTree.push(best.b);
    edges.push([best.a, best.b]);
  }
  return edges;
}
function chain(set) {
  // Start from the star farthest from the middle and always walk to the nearest star not yet visited.
  const mid = set.reduce((s, p) => [s[0] + p.dir[0], s[1] + p.dir[1], s[2] + p.dir[2]], [0, 0, 0]);
  let cur = set.reduce((bi, p, i) => (dot(p.dir, mid) < dot(set[bi].dir, mid) ? i : bi), 0);
  const left = new Set(set.keys()), edges = [];
  left.delete(cur);
  while (left.size) {
    let nx = -1, bd = 1e9;
    for (const i of left) { const d = ang(set[cur].dir, set[i].dir); if (d < bd) { bd = d; nx = i; } }
    edges.push([cur, nx]);
    left.delete(nx);
    cur = nx;
  }
  return edges;
}
function loop(set) {
  // A tree plus the shortest extra link that closes a ring of at least four stars.
  const edges = mst(set), adj = set.map(() => []);
  for (const [a, b] of edges) { adj[a].push(b); adj[b].push(a); }
  const hops = (a, b) => { const seen = new Map([[a, 0]]), q = [a]; while (q.length) { const c = q.shift(); if (c === b) return seen.get(c); for (const n of adj[c]) if (!seen.has(n)) { seen.set(n, seen.get(c) + 1); q.push(n); } } return 0; };
  let best = null;
  for (let a = 0; a < set.length; a++) for (let b = a + 1; b < set.length; b++) {
    if (adj[a].includes(b) || hops(a, b) < 3) continue;
    const d = ang(set[a].dir, set[b].dir);
    if (!best || d < best.d) best = { a, b, d };
  }
  if (best) edges.push([best.a, best.b]);
  return edges;
}
function polylines(edges) {
  // Chain the links into as few pen strokes as possible.
  const left = edges.map((e) => [...e]), out = [];
  while (left.length) {
    const line = left.shift();
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const [a, b] = left[i];
        if (a === line[line.length - 1]) line.push(b); else if (b === line[line.length - 1]) line.push(a);
        else if (b === line[0]) line.unshift(a); else if (a === line[0]) line.unshift(b); else continue;
        left.splice(i, 1); grew = true; break;
      }
    }
    out.push(line);
  }
  return out;
}

// ---- choosing patches ----
const used = new Set();
function build(centre, radius, n, kind) {
  const inside = stars.filter((s) => !used.has(s.id) && ang(s.dir, centre) <= radius).slice(0, n);
  if (inside.length < Math.min(n, kind === 'tiny' ? 2 : 4)) return null;
  const how = inside.length <= 3 ? 'chain' : kind;
  const edges = how === 'chain' ? chain(inside) : how === 'loop' ? loop(inside) : mst(inside);
  const longest = Math.max(...edges.map(([a, b]) => ang(inside[a].dir, inside[b].dir)));
  if (longest > 24) return null;
  let span = 0;
  for (const a of inside) for (const b of inside) span = Math.max(span, ang(a.dir, b.dir));
  for (const s of inside) used.add(s.id);
  return { how, stars: inside, lines: polylines(edges).map((l) => l.map((i) => inside[i].id)), span, longest };
}
const pickKind = () => { const r = rnd(); return r < 0.45 ? 'chain' : r < 0.75 ? 'tree' : 'loop'; };
const out = [];
if (approach === 'regions') {
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count, u = 1 - 2 * t, s = Math.sqrt(1 - u * u), phi = i * Math.PI * (3 - Math.sqrt(5)) + seed % 7;
    const c = build([s * Math.cos(phi), s * Math.sin(phi), u], (Math.acos(1 - 2 / count) * 180) / Math.PI * 0.85, Math.round(between(5, 11)), pickKind());
    if (c) out.push(c);
  }
} else {
  for (let tries = 0; out.length < count && tries < count * 60; tries++) {
    // Most patches are centred on a bright star, because that is what catches the eye first.
    const centre = rnd() < 0.7 ? stars[Math.floor(rnd() * rnd() * Math.min(stars.length, 400))].dir : randomDir();
    const c = approach === 'wide' ? build(centre, between(22, 42), Math.round(between(5, 9)), pickKind())
      : approach === 'tiny' ? build(centre, between(1.5, 5), rnd() < 0.5 ? 2 : 3, 'tiny')
      : build(centre, Math.exp(between(Math.log(2.5), Math.log(20))), Math.round(between(4, 13)), pickKind());
    if (c && (approach !== 'wide' || c.span > 30)) out.push(c);
  }
}

// ---- report ----
const lonlat = (d) => [((Math.atan2(d[1], d[0]) * 180) / Math.PI + 360) % 360, (Math.asin(d[2]) * 180) / Math.PI];
out.forEach((c, n) => {
  const mid = c.stars.reduce((s, p) => [s[0] + p.dir[0], s[1] + p.dir[1], s[2] + p.dir[2]], [0, 0, 0]);
  const [lon, lat] = lonlat(mid.map((v) => v / Math.hypot(...mid)));
  console.log(`#${n + 1}  ${c.how}, ${c.stars.length} stars, ${c.span.toFixed(0)} degrees across, centred lon ${lon.toFixed(0)} lat ${lat.toFixed(0)}, brightest mag ${c.stars[0].mag.toFixed(1)}`);
  console.log(`    lines: ${JSON.stringify(c.lines)}`);
});
if (!out.length) console.log('no candidates: try another seed, a fainter --maxmag, or fewer taken stars');

if (opt('sheet') && out.length) {
  const cell = 240, cols = Math.min(4, out.length), rows = Math.ceil(out.length / cols);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (v) => { const l = Math.hypot(...v); return v.map((q) => q / l); };
  let svg = '';
  out.forEach((c, n) => {
    const centre = norm(c.stars.reduce((s, p) => [s[0] + p.dir[0], s[1] + p.dir[1], s[2] + p.dir[2]], [0, 0, 0]));
    const up = Math.abs(centre[2]) > 0.98 ? [1, 0, 0] : [0, 0, 1];
    const k = dot(up, centre), north = norm(up.map((v, i) => v - k * centre[i])), right = cross(centre, north);
    // Also show the faint neighbours, so the shape is seen in its real surroundings.
    const flat = (d) => [dot(d, right) / dot(d, centre), dot(d, north) / dot(d, centre)];
    const pts = c.stars.map((s) => flat(s.dir));
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const sc = (cell * 0.6) / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
    const ox = (n % cols) * cell, oy = Math.floor(n / cols) * cell;
    const at = (p) => [ox + cell / 2 + (p[0] - cx) * sc, oy + cell / 2 - (p[1] - cy) * sc];
    svg += `<rect x="${ox}" y="${oy}" width="${cell}" height="${cell}" fill="none" stroke="#223"/><text x="${ox + 8}" y="${oy + 18}" fill="#9ab" font-size="13" font-family="sans-serif">#${n + 1} · ${c.span.toFixed(0)}°</text>`;
    for (const s of stars) {
      if (dot(s.dir, centre) < 0.5) continue;
      const p = at(flat(s.dir));
      if (p[0] < ox + 4 || p[0] > ox + cell - 4 || p[1] < oy + 22 || p[1] > oy + cell - 4) continue;
      svg += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${Math.max(0.6, 3.6 - s.mag * 0.65).toFixed(1)}" fill="#fff" opacity="${c.stars.includes(s) ? 1 : 0.45}"/>`;
    }
    const where = new Map(c.stars.map((s, i) => [s.id, at(pts[i])]));
    for (const line of c.lines) svg += `<polyline fill="none" stroke="#7fa8ff" stroke-width="1.3" opacity="0.8" points="${line.map((id) => where.get(id).map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`;
  });
  const w = cols * cell, h = rows * cell, png = opt('sheet'), html = `${png}.html`;
  writeFileSync(html, `<body style="margin:0;background:#05070d"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg}</svg></body>`);
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--screenshot=${png}`, `--window-size=${w},${h}`, `file://${html}`], { stdio: 'ignore' });
  console.log(`contact sheet: ${png} (north up; faint dots are other stars nearby)`);
}
