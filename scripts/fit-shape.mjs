// Idea first: start from a subject, sketch it as a stick figure, and search the sky for stars that fit.
// The opposite order from propose-figures.mjs, which finds shapes first and names them afterwards.
//
//   node scripts/fit-shape.mjs <x> <y> <z> --shape <file.json> [options]
//     --shape file     the sketch: {"points": [[x, y], ...], "lines": [[0, 1, 2], [1, 3], ...]}
//                      points are in any units with x to the right and y DOWN (like a drawing canvas);
//                      lines are pen strokes through point indexes. 4 to 14 points work best.
//     --count N        how many matches to report (default 6)
//     --min D --max D  how big the figure may be on the sky, in degrees across (default 8 to 45)
//     --maxmag M       faintest star to use (default 4.6)
//     --avoid file     a culture JSON whose stars are already taken
//     --free id,id     figure ids in the --avoid file whose stars may be reused (you intend to replace them)
//     --no-mirror      do not try the mirror image
//     --upright D      keep the sketch within D degrees of upright (north up); default: any rotation
//     --sheet out.png  render the matches as a numbered contact sheet, sketch in orange under the stars
//
// How it works: every pair of fairly bright stars is tried as the two sketch points that are farthest apart.
// That fixes position, size and rotation; each remaining sketch point then takes the nearest free star.
// A match scores well when its stars are bright and sit close to the sketch.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const [x, y, z] = args.slice(0, 3).map(Number);
if (![x, y, z].every(Number.isFinite) || !opt('shape')) { console.error('usage: node scripts/fit-shape.mjs <x> <y> <z> --shape sketch.json [--count N] [--min D] [--max D] [--avoid culture.json] [--free id,id] [--upright D] [--sheet out.png]'); process.exit(1); }
const sketch = JSON.parse(readFileSync(opt('shape'), 'utf8'));
const P = sketch.points, count = Number(opt('count', 6)), minSpan = Number(opt('min', 8)), maxSpan = Number(opt('max', 45));
const maxMag = Number(opt('maxmag', 4.6)), mirrorOk = !args.includes('--no-mirror'), upright = opt('upright') ? Number(opt('upright')) : null;
if (!Array.isArray(P) || P.length < 3 || P.length > 16) { console.error('the sketch needs 3 to 16 points'); process.exit(1); }

const buf = readFileSync(new URL('public/data/stars.bin', root));
const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const taken = new Set();
if (opt('avoid')) {
  const free = new Set((opt('free', '') || '').split(',').filter(Boolean));
  for (const k of JSON.parse(readFileSync(opt('avoid'), 'utf8')).constellations ?? []) if (!free.has(k.id)) for (const id of k.lines.flat()) taken.add(id);
}
const stars = [];
for (let i = 0; i < buf.length / 20; i++) {
  const dx = buf.readFloatLE(i * 20) - x, dy = buf.readFloatLE(i * 20 + 4) - y, dz = buf.readFloatLE(i * 20 + 8) - z;
  const d = Math.hypot(dx, dy, dz);
  const mag = buf.readFloatLE(i * 20 + 12) + 5 * Math.log10(Math.max(d, 1e-6) / 32.6156);
  if (mag > maxMag || d < 0.5 || taken.has(meta[i * 2])) continue;
  stars.push({ id: meta[i * 2], dir: [dx / d, dy / d, dz / d], mag });
}
stars.sort((a, b) => a.mag - b.mag);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const l = Math.hypot(...v); return v.map((q) => q / l); };
const RAD = Math.PI / 180;

// The two sketch points farthest apart anchor the fit.
let ia = 0, ib = 1, far = 0;
for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); if (d > far) { far = d; ia = i; ib = j; } }
const edges = [];
for (const l of sketch.lines) for (let j = 1; j < l.length; j++) edges.push([l[j - 1], l[j]]);
const meanEdge = edges.reduce((s, [a, b]) => s + Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]), 0) / edges.length / far;

const anchors = stars.filter((s) => s.mag <= Math.min(maxMag, 3.6));
const found = [];
for (const A of anchors) for (const B of anchors) {
  if (A === B) continue;
  const sep = Math.acos(Math.max(-1, Math.min(1, dot(A.dir, B.dir)))) / RAD;
  if (sep < minSpan || sep > maxSpan) continue;
  // Flat view centred between the two anchors, north up, x to the right.
  const centre = norm([A.dir[0] + B.dir[0], A.dir[1] + B.dir[1], A.dir[2] + B.dir[2]]);
  const up = Math.abs(centre[2]) > 0.98 ? [1, 0, 0] : [0, 0, 1];
  const k = dot(up, centre), north = norm(up.map((v, i) => v - k * centre[i])), right = cross(centre, north);
  const flat = (d) => [dot(d, right) / dot(d, centre), -dot(d, north) / dot(d, centre)]; // y down, like the sketch
  const fa = flat(A.dir), fb = flat(B.dir);
  const near = stars.filter((s) => dot(s.dir, centre) > Math.cos(Math.min(80, sep * 1.2) * RAD)).map((s) => ({ s, f: flat(s.dir) }));
  for (const mirror of mirrorOk ? [1, -1] : [1]) {
    // Similarity transform taking sketch points ia, ib onto the anchors: w = m * z + t in complex numbers.
    const za = [P[ia][0] * mirror, P[ia][1]], zb = [P[ib][0] * mirror, P[ib][1]];
    const dz = [zb[0] - za[0], zb[1] - za[1]], dw = [fb[0] - fa[0], fb[1] - fa[1]], den = dz[0] * dz[0] + dz[1] * dz[1];
    const m = [(dw[0] * dz[0] + dw[1] * dz[1]) / den, (dw[1] * dz[0] - dw[0] * dz[1]) / den];
    if (upright !== null) { let rot = Math.atan2(m[1], m[0]) / RAD; rot = Math.abs(((rot + 540) % 360) - 180); if (rot > upright) continue; }
    const tol = Math.hypot(dw[0], dw[1]) * meanEdge * 0.3;
    const usedHere = new Set([A, B]), pick = new Array(P.length);
    pick[ia] = A; pick[ib] = B;
    let score = (5 - A.mag) + (5 - B.mag), ok = true;
    for (let i = 0; i < P.length && ok; i++) {
      if (i === ia || i === ib) continue;
      const zx = P[i][0] * mirror - za[0], zy = P[i][1] - za[1];
      const w = [fa[0] + m[0] * zx - m[1] * zy, fa[1] + m[1] * zx + m[0] * zy];
      let best = null, bestVal = -1e9;
      for (const c of near) {
        if (usedHere.has(c.s)) continue;
        const d = Math.hypot(c.f[0] - w[0], c.f[1] - w[1]);
        if (d > tol) continue;
        const val = (5 - c.s.mag) - 3 * (d / tol) ** 2;
        if (val > bestVal) { bestVal = val; best = c.s; }
      }
      if (!best) ok = false; else { pick[i] = best; usedHere.add(best); score += bestVal; }
    }
    if (ok) found.push({ score: score / P.length, pick, sep, mirror, centre, m, fa, za, north, right });
  }
}
found.sort((a, b) => b.score - a.score);
const out = [], seen = new Set();
for (const f of found) {
  // Skip matches that mostly reuse the stars of a better one.
  if (f.pick.filter((s) => seen.has(s.id)).length > P.length / 3) continue;
  for (const s of f.pick) seen.add(s.id);
  out.push(f);
  if (out.length >= count) break;
}

const lonlat = (d) => [((Math.atan2(d[1], d[0]) * 180) / Math.PI + 360) % 360, (Math.asin(d[2]) * 180) / Math.PI];
out.forEach((f, n) => {
  const [lon, lat] = lonlat(f.centre);
  const mags = f.pick.map((s) => s.mag);
  console.log(`#${n + 1}  score ${f.score.toFixed(2)}, about ${f.sep.toFixed(0)} degrees across, centred lon ${lon.toFixed(0)} lat ${lat.toFixed(0)}, stars mag ${Math.min(...mags).toFixed(1)} to ${Math.max(...mags).toFixed(1)}${f.mirror < 0 ? ', mirrored' : ''}`);
  console.log(`    lines: ${JSON.stringify(sketch.lines.map((l) => l.map((i) => f.pick[i].id)))}`);
});
if (!out.length) console.log('no match: loosen the sketch (fewer points), allow fainter stars with --maxmag, widen --min/--max, or free some figures with --free');

if (opt('sheet') && out.length) {
  const cell = 280, cols = Math.min(3, out.length), rows = Math.ceil(out.length / cols);
  let svg = '';
  out.forEach((f, n) => {
    const flat = (d) => [dot(d, f.right) / dot(d, f.centre), -dot(d, f.north) / dot(d, f.centre)];
    const ideal = P.map((p) => { const zx = p[0] * f.mirror - f.za[0], zy = p[1] - f.za[1]; return [f.fa[0] + f.m[0] * zx - f.m[1] * zy, f.fa[1] + f.m[1] * zx + f.m[0] * zy]; });
    const xs = ideal.map((p) => p[0]), ys = ideal.map((p) => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const sc = (cell * 0.62) / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
    const ox = (n % cols) * cell, oy = Math.floor(n / cols) * cell;
    const at = (p) => [ox + cell / 2 + (p[0] - cx) * sc, oy + cell / 2 + (p[1] - cy) * sc];
    const pts = (list) => list.map((p) => at(p).map((v) => v.toFixed(1)).join(',')).join(' ');
    svg += `<rect x="${ox}" y="${oy}" width="${cell}" height="${cell}" fill="none" stroke="#223"/><text x="${ox + 8}" y="${oy + 18}" fill="#9ab" font-size="13" font-family="sans-serif">#${n + 1} · ${f.sep.toFixed(0)}° · score ${f.score.toFixed(1)}</text>`;
    for (const l of sketch.lines) svg += `<polyline fill="none" stroke="#ff9a4d" stroke-width="5" opacity="0.35" stroke-linejoin="round" points="${pts(l.map((i) => ideal[i]))}"/>`;
    for (const s of stars) {
      if (dot(s.dir, f.centre) < 0.4) continue;
      const p = at(flat(s.dir));
      if (p[0] < ox + 4 || p[0] > ox + cell - 4 || p[1] < oy + 22 || p[1] > oy + cell - 4) continue;
      svg += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${Math.max(0.6, 3.6 - s.mag * 0.65).toFixed(1)}" fill="#fff" opacity="${f.pick.includes(s) ? 1 : 0.4}"/>`;
    }
    for (const l of sketch.lines) svg += `<polyline fill="none" stroke="#7fa8ff" stroke-width="1.3" points="${pts(l.map((i) => flat(f.pick[i].dir)))}"/>`;
  });
  const w = cols * cell, h = rows * cell, png = opt('sheet'), html = `${png}.html`;
  writeFileSync(html, `<body style="margin:0;background:#05070d"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg}</svg></body>`);
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--screenshot=${png}`, `--window-size=${w},${h}`, `file://${html}`], { stdio: 'ignore' });
  console.log(`contact sheet: ${png} (north up; the sketch is the thick orange line, the stars found are joined in blue)`);
}
