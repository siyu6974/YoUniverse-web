// Light of the Gaia rows too faint to be drawn as points, as three shells of distance from the Sun, blurred, galactic l/b maps.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { execSync } from 'node:child_process';
const W = process.cwd(), src = W + '/data/source/gaia/', w = 1024, h = 512, D = Math.PI / 180, out = W + '/public/data/mw/'; execSync(`mkdir -p ${out}`);
const dir = (ra, de) => [Math.cos(de * D) * Math.cos(ra * D), Math.cos(de * D) * Math.sin(ra * D), Math.sin(de * D)], C = dir(266.405, -28.936), P = dir(192.859, 27.128), E = [P[1] * C[2] - P[2] * C[1], P[2] * C[0] - P[0] * C[2], P[0] * C[1] - P[1] * C[0]];
const K = [0, 1, 2].map(() => [0, 1].map(() => new Float64Array(w * h)));
const S = [0, 1, 2].map(() => [0, 1, 2].map(() => new Float64Array(w * h)));
for (const f of readdirSync(src).filter((f) => f.endsWith('.gz'))) {
  const t = gunzipSync(readFileSync(src + f)).toString('latin1'), a = t.indexOf('>', t.indexOf('<STREAM')) + 1, b = Buffer.from(t.slice(a, t.indexOf('</STREAM>')), 'base64'), far = f.startsWith('far');
  for (let o = 0; o < b.length; o += 33) { const g = b.readInt32BE(o + 25) / 100, c = (b[o] & 1) ? .8 : b.readInt32BE(o + 29) / 100; if (g < 8.5) continue;
    const s = far ? 2 : b.readInt32BE(o + 9) > 2000 ? 0 : 1; // 1630 ly
    const u = dir(b.readInt32BE(o + 1) / 1e4, b.readInt32BE(o + 5) / 1e4), x = u[0] * C[0] + u[1] * C[1] + u[2] * C[2], y = u[0] * E[0] + u[1] * E[1] + u[2] * E[2], z = u[0] * P[0] + u[1] * P[1] + u[2] * P[2];
    const l = Math.atan2(y, x) / D, B = Math.asin(z) / D, i = Math.min(h - 1, Math.floor((90 - B) / 180 * h)) * w + (Math.floor((180 - l) / 360 * w) + w) % w;
    if (!(b[o] & 1) && c < 3.5 && (far ? c > 1 : c < 2.6)) { K[s][0][i]++; K[s][1][i] += c; }
    // A single bright star must not leave a blob of its own.
    const fl = Math.min(10 ** (-.4 * g), 10 ** (-.4 * 10)) * 1e6;
    S[s][0][i] += fl * 10 ** (.4 * .4 * (c - .7)); S[s][1][i] += fl; S[s][2][i] += fl * 10 ** (-.4 * .6 * (c - .7)); } }
/** Blur of `sig` degrees on the sphere: wider along longitude near the poles. */
function blur(a, sigL, sigB) {
  const t = new Float64Array(w * h), r = new Float64Array(w * h);
  for (let y = 0; y < h; y++) { const s = Math.min(w / 5, sigL / (360 / w) / Math.max(.02, Math.cos((90 - (y + .5) / h * 180) * D))), n = Math.ceil(s * 2.5), k = []; let q = 0; for (let j = -n; j <= n; j++) { k.push(Math.exp(-j * j / 2 / s / s)); q += k.at(-1); }
    for (let x = 0; x < w; x++) { let v = 0; for (let j = -n; j <= n; j++) v += a[y * w + ((x + j) % w + w) % w] * k[j + n]; t[y * w + x] = v / q; } }
  const s = sigB / (180 / h), n = Math.ceil(s * 2.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0, q = 0; for (let j = -n; j <= n; j++) { const yy = y + j; if (yy < 0 || yy >= h) continue; const k = Math.exp(-j * j / 2 / s / s) * Math.cos((90 - (yy + .5) / h * 180) * D); v += t[yy * w + x] * k; q += k; } r[y * w + x] = v / q; }
  return r;
}
const area = (i) => Math.cos((90 - (Math.floor(i / w) + .5) / h * 180) * D);
const M = S.map((sh, si) => sh.map((c) => blur(c.map((v, i) => v / area(i)), [.7, .55, .8][si], [.7, .55, .8][si])));
const gain = [1, 1, 2.2];
let top = 0; const tot = new Float64Array(w * h); for (let i = 0; i < w * h; i++) { tot[i] = M.reduce((s, m, k) => s + m[1][i] * gain[k], 0); }
top = [...tot].sort((a, b) => a - b)[Math.floor(w * h * .999)];
M.forEach((m, s) => { const px = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) px[i * 3 + k] = Math.min(255, Math.round(255 * Math.sqrt(m[k][i] * gain[s] / top) )); writeFileSync('/private/tmp/claude-501/s/777345166453/scratchpad/s.ppm', Buffer.concat([Buffer.from(`P6 ${w} ${h} 255\n`), px])); execSync(`sips -s format png /private/tmp/claude-501/s/777345166453/scratchpad/s.ppm --out ${out}shell-${s}.png`); });
// Dust, from how much redder stars look than the same kind of stars far from the band: colour excess added in each layer of distance.
const red = K.map(([n, c], s) => { const sg = [.8, .6, 1.2][s], N = blur(n, sg, sg), Q = blur(c, sg, sg), clean = []; const m = N.map((v, i) => Q[i] / Math.max(v, 1e-6));
  for (let i = 0; i < w * h; i++) if (Math.abs(90 - (Math.floor(i / w) + .5) / h * 180) > 50 && N[i] > .01) clean.push(m[i]); clean.sort((a, b) => a - b); const base = clean[Math.floor(clean.length * .5)]; console.log('base colour', s, base.toFixed(3)); return m.map((v, i) => N[i] < .002 ? 0 : Math.max(0, v - base - .03)); });
const px = Buffer.alloc(w * h * 3); for (let i = 0; i < w * h; i++) { const a = red[0][i], b = Math.max(a, red[1][i]), c = Math.max(b, red[2][i]); [a, b - a, c - b].forEach((v, k) => { px[i * 3 + k] = Math.min(255, 255 * Math.sqrt(v / 2)); }); }
writeFileSync('/private/tmp/claude-501/s/777345166453/scratchpad/s.ppm', Buffer.concat([Buffer.from(`P6 ${w} ${h} 255\n`), px])); execSync(`sips -s format png /private/tmp/claude-501/s/777345166453/scratchpad/s.ppm --out ${out}dust.png`);
