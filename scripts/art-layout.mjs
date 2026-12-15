// Helps draw artwork for a figure in a hand-written culture (data/cultures/*.json).
//
//   node scripts/art-layout.mjs <culture.json> <figureId>
//     Prints where each star of the figure sits on a 512x512 canvas, as seen from the culture's vantage
//     point with north up (the same way round as in the app), plus a ready "artwork" block with anchors.
//
//   node scripts/art-layout.mjs <culture.json> <figureId> --preview <out.png>
//     Renders public/cultures/<cultureId>/<figureId>.svg under the figure's lines and stars, to check the fit.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const [file, figId, flag, outPng] = process.argv.slice(2);
const c = JSON.parse(readFileSync(file, 'utf8'));
const k = c.constellations.find((x) => x.id === figId);
if (!k) { console.error(`no figure "${figId}". Figures: ${c.constellations.map((x) => x.id).join(', ')}`); process.exit(1); }
const buf = readFileSync(new URL('public/data/stars.bin', root));
const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const index = new Map();
for (let i = 0; i < meta.length / 2; i++) index.set(meta[i * 2], i);
const [ox, oy, oz] = c.vantage.pos;
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const ids = [...new Set(k.lines.flat())];
const dirs = ids.map((id) => {
  const i = index.get(id);
  return norm([buf.readFloatLE(i * 20) - ox, buf.readFloatLE(i * 20 + 4) - oy, buf.readFloatLE(i * 20 + 8) - oz]);
});
const centre = norm(dirs.reduce((s, d) => [s[0] + d[0], s[1] + d[1], s[2] + d[2]], [0, 0, 0]));
let up = [0, 0, 1];
if (Math.abs(dot(up, centre)) > 0.98) up = [1, 0, 0];
const north = norm(up.map((x, i) => x - dot(up, centre) * centre[i]));
const right = cross(centre, north);
// Gnomonic projection around the figure's centre.
const flat = dirs.map((d) => [dot(d, right) / dot(d, centre), dot(d, north) / dot(d, centre)]);
const xs = flat.map((p) => p[0]), ys = flat.map((p) => p[1]);
const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1e-6);
const S = 512, fit = 0.62; // the figure fills the middle 62% so the drawing has room around it
const px = flat.map((p) => [S / 2 + ((p[0] - cx) / span) * S * fit, S / 2 - ((p[1] - cy) / span) * S * fit]);
const at = new Map(ids.map((id, i) => [id, px[i]]));

// Anchors: the three stars spanning the largest triangle.
let best = [0, 1, 2], bestArea = -1;
for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) for (let d = b + 1; d < ids.length; d++) {
  const area = Math.abs((px[b][0] - px[a][0]) * (px[d][1] - px[a][1]) - (px[d][0] - px[a][0]) * (px[b][1] - px[a][1]));
  if (area > bestArea) { bestArea = area; best = [a, b, d]; }
}
const artwork = {
  src: `cultures/${c.id}/${k.id}.svg`,
  anchors: best.map((i) => ({ uv: [+(px[i][0] / S).toFixed(4), +(px[i][1] / S).toFixed(4)], star: ids[i] })),
};

if (flag === '--preview') {
  const svgPath = new URL(`public/cultures/${c.id}/${k.id}.svg`, root);
  if (!existsSync(svgPath)) { console.error(`missing ${svgPath.pathname}`); process.exit(1); }
  const art = readFileSync(svgPath).toString('base64');
  const lines = k.lines.map((poly) => `<polyline fill="none" stroke="#f55" stroke-width="1.5" points="${poly.map((id) => at.get(id).map((v) => v.toFixed(1)).join(',')).join(' ')}"/>`).join('');
  const dots = px.map((p) => `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="4" fill="#ff0"/>`).join('');
  const html = `<body style="margin:0;background:#05070d"><div style="position:relative;width:512px;height:512px"><img src="data:image/svg+xml;base64,${art}" width="512" height="512" style="position:absolute"><svg width="512" height="512" style="position:absolute">${lines}${dots}</svg></div></body>`;
  const tmp = `${outPng}.html`;
  writeFileSync(tmp, html);
  execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--screenshot=${outPng}`, '--window-size=512,512', `file://${tmp}`], { stdio: 'ignore' });
  console.log(`wrote ${outPng} (art in white, figure lines in red, stars in yellow)`);
} else {
  console.log(`${k.name}: stars on a 512x512 canvas (x right, y down, north up)`);
  for (const id of ids) console.log(`  star ${id}\tx ${at.get(id)[0].toFixed(0)}\ty ${at.get(id)[1].toFixed(0)}`);
  console.log('lines:');
  for (const poly of k.lines) console.log('  ' + poly.map((id) => at.get(id).map((v) => v.toFixed(0)).join(',')).join(' -> '));
  console.log('artwork block for the figure:');
  console.log(JSON.stringify(artwork));
}
