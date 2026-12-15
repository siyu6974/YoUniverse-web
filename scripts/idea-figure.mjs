// Idea first, the whole way: a subject is drawn once, with a stick-figure sketch marking its joints, and only then
// are stars found for it. Because the drawing exists before the stars, it does not have to be bent to fit them:
// the stars are chosen to sit on its joints.
//
// An idea is two files side by side in data/cultures/ideas/<cultureId>/:
//   <id>.json  {"id", "name", "story", "points": [[x, y], ...], "lines": [[0, 1, 2], ...], "min": 12, "max": 40}
//              points are the joints of the drawing on its 512x512 canvas (x right, y down); lines are pen strokes
//              through point indexes; min/max are how big the figure may be on the sky, in degrees across.
//   <id>.svg   the drawing itself, 512x512, passing through those points.
//
//   node scripts/idea-figure.mjs sheet <ideasDir> <out.png>
//     Shows every idea in the folder: drawing in its own colour, sketch in orange with point numbers.
//
//   node scripts/idea-figure.mjs find <culture.json> <idea.json> [--free id,id] [--sheet out.png] [fit-shape options]
//     Searches the culture's sky for stars that fit the sketch (runs scripts/fit-shape.mjs from the culture's
//     vantage point, leaving out stars that other figures already use; --free names figures you would retire).
//
//   node scripts/idea-figure.mjs apply <culture.json> <idea.json> --lines '<lines from find>' [--replace id,id] [--preview out.png]
//     Adds the figure to the culture with its drawing placed so every star sits as near its joint as possible,
//     and retires those figures named by --replace whose stars it takes. Re-applying an idea replaces the earlier version of it.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const [mode, ...rest] = process.argv.slice(2);
const opt = (name, def) => { const i = rest.indexOf('--' + name); return i >= 0 ? rest[i + 1] : def; };
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const shoot = (html, png, w, h) => {
  writeFileSync(`${png}.html`, `<body style="margin:0;background:#05070d">${html}</body>`);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--screenshot=${png}`, `--window-size=${w},${h}`, `file://${png}.html`], { stdio: 'ignore' });
};
const img = (svgFile, x, y, s) => `<img src="data:image/svg+xml;base64,${readFileSync(svgFile).toString('base64')}" width="${s}" height="${s}" style="position:absolute;left:${x}px;top:${y}px">`;

if (mode === 'sheet') {
  const [dir, png] = rest;
  const ideas = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  const cell = 384, cols = Math.min(4, ideas.length), rows = Math.ceil(ideas.length / cols), k = cell / 512;
  let html = '', svg = '';
  ideas.forEach((f, n) => {
    const idea = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')), ox = (n % cols) * cell, oy = Math.floor(n / cols) * cell;
    html += img(`${dir}/${f.replace(/\.json$/, '.svg')}`, ox, oy, cell);
    svg += `<rect x="${ox}" y="${oy}" width="${cell}" height="${cell}" fill="none" stroke="#223"/><text x="${ox + 8}" y="${oy + 18}" fill="#9ab" font-size="13" font-family="sans-serif">${idea.name}</text>`;
    for (const l of idea.lines) svg += `<polyline fill="none" stroke="#ff7a2d" stroke-width="1.2" points="${l.map((i) => `${ox + idea.points[i][0] * k},${oy + idea.points[i][1] * k}`).join(' ')}"/>`;
    idea.points.forEach((p, i) => { svg += `<circle cx="${ox + p[0] * k}" cy="${oy + p[1] * k}" r="3" fill="#ff0"/><text x="${ox + p[0] * k + 5}" y="${oy + p[1] * k - 4}" fill="#ff0" font-size="11" font-family="sans-serif">${i}</text>`; });
  });
  shoot(`<div style="position:relative">${html}<svg width="${cols * cell}" height="${rows * cell}" style="position:absolute;left:0;top:0">${svg}</svg></div>`, png, cols * cell, rows * cell);
  console.log(`wrote ${png}`);
} else if (mode === 'find') {
  const [cultureFile, ideaFile] = rest;
  const c = JSON.parse(readFileSync(cultureFile, 'utf8')), idea = JSON.parse(readFileSync(ideaFile, 'utf8'));
  // The idea's own earlier version never blocks a new search.
  const free = [idea.id, ...(opt('free', '') || '').split(',').filter(Boolean)].join(',');
  const pass = rest.slice(2).filter((a, i, all) => a !== '--free' && all[i - 1] !== '--free');
  const has = (n) => pass.includes('--' + n);
  execFileSync('node', [fileURLToPath(new URL('scripts/fit-shape.mjs', root)), ...c.vantage.pos.map(String), '--shape', ideaFile, '--avoid', cultureFile, '--free', free,
    ...(has('min') ? [] : ['--min', String(idea.min ?? 8)]), ...(has('max') ? [] : ['--max', String(idea.max ?? 45)]), ...pass], { stdio: 'inherit' });
} else if (mode === 'apply') {
  const [cultureFile, ideaFile] = rest;
  const c = JSON.parse(readFileSync(cultureFile, 'utf8')), idea = JSON.parse(readFileSync(ideaFile, 'utf8'));
  const lines = JSON.parse(opt('lines'));
  const buf = readFileSync(new URL('public/data/stars.bin', root));
  const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
  const index = new Map();
  for (let i = 0; i < meta.length / 2; i++) index.set(meta[i * 2], i);
  const [ox, oy, oz] = c.vantage.pos;
  // Which star took which joint: the lines from `find` run through the same joints as the sketch's lines.
  const starOf = new Map();
  idea.lines.forEach((l, a) => l.forEach((p, b) => starOf.set(p, lines[a][b])));
  const joints = [...starOf.keys()], ids = joints.map((p) => starOf.get(p));
  if (new Set(ids).size !== ids.length) { console.error('the lines do not match the sketch (a star is used for two joints)'); process.exit(1); }
  const dirs = ids.map((id) => {
    const i = index.get(id);
    if (i === undefined) { console.error(`unknown star ${id}`); process.exit(1); }
    const v = [buf.readFloatLE(i * 20) - ox, buf.readFloatLE(i * 20 + 4) - oy, buf.readFloatLE(i * 20 + 8) - oz], l = Math.hypot(...v);
    return v.map((q) => q / l);
  });
  const want = joints.map((p) => [idea.points[p][0] / 512, idea.points[p][1] / 512]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // Anchors: the three stars whose joints span the largest triangle on the drawing.
  let best = [0, 1, 2], area = -1;
  for (let a = 0; a < want.length; a++) for (let b = a + 1; b < want.length; b++) for (let d = b + 1; d < want.length; d++) {
    const ar = Math.abs((want[b][0] - want[a][0]) * (want[d][1] - want[a][1]) - (want[d][0] - want[a][0]) * (want[b][1] - want[a][1]));
    if (ar > area) { area = ar; best = [a, b, d]; }
  }
  // The app places a picture point by weighting the three anchor directions (src/rig.ts pinUv). For fixed stars
  // each star's spot on the picture is linear in the anchors' picture positions, so the positions that put every
  // star nearest its joint come from one small least-squares solve.
  const [s0, s1, s2] = best.map((i) => dirs[i]), det = dot(s0, cross(s1, s2));
  const W = dirs.map((d) => { const w = [dot(d, cross(s1, s2)) / det, dot(s0, cross(d, s2)) / det, dot(s0, cross(s1, d)) / det], s = w[0] + w[1] + w[2]; return w.map((q) => q / s); });
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], R = [[0, 0], [0, 0], [0, 0]];
  W.forEach((w, i) => { for (let r = 0; r < 3; r++) { for (let k = 0; k < 3; k++) M[r][k] += w[r] * w[k]; R[r][0] += w[r] * want[i][0]; R[r][1] += w[r] * want[i][1]; } });
  const solve = (col) => {
    const A = M.map((row, r) => [...row, R[r][col]]);
    for (let p = 0; p < 3; p++) {
      let big = p;
      for (let r = p + 1; r < 3; r++) if (Math.abs(A[r][p]) > Math.abs(A[big][p])) big = r;
      [A[p], A[big]] = [A[big], A[p]];
      for (let r = 0; r < 3; r++) if (r !== p) { const f = A[r][p] / A[p][p]; for (let k = p; k < 4; k++) A[r][k] -= f * A[p][k]; }
    }
    return A.map((row, r) => row[3] / row[r]);
  };
  const ux = solve(0), uy = solve(1);
  const spot = W.map((w) => [w[0] * ux[0] + w[1] * ux[1] + w[2] * ux[2], w[0] * uy[0] + w[1] * uy[1] + w[2] * uy[2]]);
  const off = spot.map((p, i) => Math.hypot(p[0] - want[i][0], p[1] - want[i][1]) * 512);
  const size = Math.max(...want.flatMap((a) => want.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1])))) * 512;
  console.log(`${idea.name}: stars sit ${(off.reduce((s, v) => s + v, 0) / off.length / size * 100).toFixed(1)}% of the figure's size from their joints on average, worst ${(Math.max(...off) / size * 100).toFixed(1)}%`);

  const artDir = new URL(`public/cultures/${c.id}/`, root);
  mkdirSync(artDir, { recursive: true });
  copyFileSync(ideaFile.replace(/\.json$/, '.svg'), new URL(`${idea.id}.svg`, artDir));
  const figure = {
    id: idea.id, name: idea.name, story: idea.story, lines, approach: 'idea',
    artwork: { src: `cultures/${c.id}/${idea.id}.svg`, anchors: best.map((i, k) => ({ uv: [+ux[k].toFixed(4), +uy[k].toFixed(4)], star: ids[i] })) },
  };
  // A figure named by --replace is retired only if the new figure really takes one of its stars.
  const mine = new Set(ids), may = new Set((opt('replace', '') || '').split(',').filter(Boolean));
  const drop = new Set([idea.id, ...c.constellations.filter((k) => may.has(k.id) && k.lines.flat().some((id) => mine.has(id))).map((k) => k.id)]);
  const gone = c.constellations.filter((k) => drop.has(k.id) && k.id !== idea.id).map((k) => k.name);
  const kept = c.constellations.filter((k) => !drop.has(k.id));
  for (const k of kept) if (k.lines.flat().some((id) => mine.has(id))) console.log(`warning: shares a star with ${k.name} (${k.id})`);
  c.constellations = [figure, ...kept];
  // One figure per line keeps the file readable and its history easy to follow.
  const { constellations, ...head } = c;
  writeFileSync(cultureFile, JSON.stringify(head, null, 2).replace(/\n}$/, ',\n  "constellations": [\n') + constellations.map((k) => '    ' + JSON.stringify(k)).join(',\n') + '\n  ]\n}\n');
  console.log(`added ${idea.name} to ${c.name}${gone.length ? `, retired ${gone.join(', ')}` : ''}; now ${c.constellations.length} figures`);

  if (opt('preview')) {
    const at = new Map(ids.map((id, i) => [id, spot[i].map((v) => v * 512)]));
    const svg = lines.map((l) => `<polyline fill="none" stroke="#f55" stroke-width="1.5" points="${l.map((id) => at.get(id).map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`).join('')
      + spot.map((p) => `<circle cx="${(p[0] * 512).toFixed(1)}" cy="${(p[1] * 512).toFixed(1)}" r="4" fill="#ff0"/>`).join('');
    shoot(`<div style="position:relative">${img(ideaFile.replace(/\.json$/, '.svg'), 0, 0, 512)}<svg width="512" height="512" style="position:absolute;left:0;top:0">${svg}</svg></div>`, opt('preview'), 512, 512);
    console.log(`wrote ${opt('preview')} (drawing, with the figure's lines in red and its stars in yellow where they sit on it)`);
  }
} else {
  console.error('usage: node scripts/idea-figure.mjs sheet|find|apply ... (see the top of the file)');
  process.exit(1);
}
