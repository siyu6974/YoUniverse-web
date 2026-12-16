// The shapes of the nebulae, drawn by hand after survey photographs: where the bright rims, filaments and dark lanes lie.
// Each is a function of a place on the sky as seen from Earth, west to the right and north up, with 1 at the radius the app draws it with.
// It gives the colour and strength of the glow there, how much dust hides what is behind, how far behind (+) or in front (-) of the
// middle the gas lies, and how deep it is. Depth is a guess from what is known of each: a bowl, a shell, a tube, a sheet.

const { abs, cos, exp, floor, hypot, max, min, PI, sin, sqrt, atan2 } = Math;
export const clamp = (v, a = 0, b = 1) => min(b, max(a, v));
const step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const bell = (v) => exp(-v * v);

// Smooth random values from a fixed recipe, so that every build gives the same picture.
const hash = (i, j, s) => { let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function noise(x, y, s) {
  const i = floor(x), j = floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  return mix(mix(hash(i, j, s), hash(i + 1, j, s), a), mix(hash(i, j + 1, s), hash(i + 1, j + 1, s), a), b);
}
/** Cloudy values around 0.5. `k` is how many lumps fit in a length of 1. */
function fbm(x, y, k, s, octaves = 5) {
  let sum = 0, amp = 0.5, total = 0, px = x * k + s * 3.7, py = y * k - s * 1.9;
  for (let o = 0; o < octaves; o++) { sum += amp * noise(px, py, s + o); total += amp; amp *= 0.55; [px, py] = [px * 1.62 - py * 1.18 + 5.1, px * 1.18 + py * 1.62 - 3.3]; }
  return sum / total;
}
/** Thin crumpled threads: near 1 on a thread, near 0 between. */
const threads = (x, y, k, s, sharp = 6) => (1 - abs(2 * fbm(x, y, k, s, 4) - 1)) ** (sharp * 2);
const warp = (x, y, k, by, s) => [x + (fbm(x, y, k, s) - 0.5) * by * 2, y + (fbm(x, y, k, s + 50) - 0.5) * by * 2];

/** A spot of light: 1 in the middle, sinking away; `a` turns it, in degrees counter-clockwise. */
function spot(x, y, cx, cy, rx, ry = rx, a = 0) {
  const c = cos((a * PI) / 180), s = sin((a * PI) / 180), u = ((x - cx) * c + (y - cy) * s) / rx, v = (-(x - cx) * s + (y - cy) * c) / ry;
  return exp(-u * u - v * v);
}
/** A smooth line through points: gives, for a place, the distance, the side it is on (+ to the left), and how far along (0 to 1). */
function path(points, closed = false) {
  const pts = [], n = points.length, at = (i) => (closed ? points[(i + n) % n] : points[clamp(i, 0, n - 1)]);
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < 10; k++) {
    const t = k / 10, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    pts.push([0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3)));
  }
  pts.push(closed ? pts[0] : points[n - 1]);
  const lens = [0]; for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const all = lens[lens.length - 1];
  return (x, y) => {
    let best = 1e9, side = 1, s = 0;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], dx = pts[i][0] - ax, dy = pts[i][1] - ay, l2 = dx * dx + dy * dy || 1e-9, t = clamp(((x - ax) * dx + (y - ay) * dy) / l2), ex = x - ax - dx * t, ey = y - ay - dy * t, d = ex * ex + ey * ey;
      if (d < best) { best = d; side = dx * ey - dy * ex >= 0 ? 1 : -1; s = (lens[i - 1] + sqrt(l2) * t) / all; }
    }
    return { d: sqrt(best), side, s };
  };
}
/** Inside a closed outline: distance to its edge, positive inside. */
function area(points) {
  const p = path(points, true); let turn = 0;
  points.forEach(([x, y], i) => { const [u, v] = points[(i + 1) % points.length]; turn += x * v - u * y; });
  return (x, y) => { const q = p(x, y); return q.d * q.side * (turn > 0 ? 1 : -1); };
}
/** A bundle of `n` thin strands that wander about a line, broken here and there. */
function strands(points, { n = 4, spread = 0.04, w = 0.008, s = 1, broken = 0.35, taper = 0.12 } = {}) {
  const p = path(points);
  return (x, y) => {
    const q = p(x, y), off = q.d * q.side; if (q.d > spread * 3.5 + w * 4) return 0;
    let sum = 0.4 * bell(q.d / (spread * 1.3 + w)) * step(0.35, 0.75, fbm(x, y, 9, s + 40));
    for (let i = 0; i < n; i++) {
      const at = (fbm(q.s * 3, i * 3.1, 1, s + i, 3) - 0.5) * 5 * spread, on = step(broken - 0.12, broken + 0.2, fbm(q.s * 9, i * 7.7, 1, s + 20 + i, 3));
      sum += on * bell((off - at) / (w * (0.7 + 0.8 * hash(i, 3, s)))) * (0.3 + 0.8 * hash(i, 9, s));
    }
    return sum * step(0, taper, q.s) * step(0, taper, 1 - q.s);
  };
}
const line = (points) => path(points);
/** A dark lane along a line: ragged, uneven and fading towards its far end. */
const lane = (points, w0, w1 = w0, s = 1) => {
  const p = path(points);
  return (x, y) => {
    const [u, v] = warp(x, y, 11, 0.03, s + 300), q = p(u, v), w = mix(w0, w1, q.s) * (0.2 + 0.95 * fbm(u, v, 7, s + 310)), n = fbm(u, v, 13, s + 320);
    return clamp((bell(q.d / w) + 0.45 * bell(q.d / (w * 3)) * step(0.42, 0.65, n)) * (0.45 + 0.9 * n) * step(1.0, 0.5, q.s));
  };
};
/** Distance from an ellipse's rim, in parts of its radius: 0 in the middle, 1 on the rim. */
const oval = (x, y, cx, cy, rx, ry, a = 0) => { const c = cos((a * PI) / 180), s = sin((a * PI) / 180); return hypot(((x - cx) * c + (y - cy) * s) / rx, (-(x - cx) * s + (y - cy) * c) / ry); };

const RED = [1, 0.2, 0.26], PINK = [1, 0.42, 0.48], ROSE = [1, 0.6, 0.62], WHITE = [1, 0.9, 0.86], TEAL = [0.2, 0.75, 0.72], BLUE = [0.3, 0.5, 1], ICE = [0.6, 0.75, 1], GOLD = [1, 0.68, 0.36], ORANGE = [1, 0.46, 0.22], MAUVE = [0.62, 0.45, 0.8], CREAM = [1, 0.86, 0.62];
/** Adds up parts: pairs of a colour and a strength. */
const light = (...parts) => { const o = [0, 0, 0]; for (const [c, k] of parts) for (let i = 0; i < 3; i++) o[i] += c[i] * max(0, k); return o; };
const out = (rgb, dust = 0, z = 0, deep = 0.25) => ({ rgb, dust, z, deep });
const lumpy = (x, y, s, k = 3) => fbm(x, y, k, s) - 0.5;

/** The same shape in a ball `k` times wider, so that its outlying parts fit. */
const inWider = (k, shape) => (x, y) => { const o = shape(x * k, y * k); return { ...o, z: o.z / k, deep: o.deep / k }; };

const orion = (() => {
  const loop = path([[0.05, 0.12], [0.24, 0.19], [0.41, 0.08], [0.48, -0.14], [0.4, -0.34], [0.2, -0.47], [-0.04, -0.46], [-0.2, -0.36], [-0.28, -0.2], [-0.2, -0.07], [-0.09, -0.02]], true);
  const inside = area([[0.05, 0.12], [0.24, 0.19], [0.41, 0.08], [0.48, -0.14], [0.4, -0.34], [0.2, -0.47], [-0.04, -0.46], [-0.2, -0.36], [-0.28, -0.2], [-0.2, -0.07], [-0.09, -0.02]]);
  const bar = line([[-0.1, 0.0], [-0.05, -0.045], [0.01, -0.085]]), bay = line([[-0.36, 0.14], [-0.22, 0.1], [-0.11, 0.065], [-0.035, 0.035]]), gap = line([[-0.2, 0.1], [-0.05, 0.085], [0.06, 0.12], [0.2, 0.22]]);
  const man = line([[-0.1, 0.6], [0, 0.67], [0.05, 0.75], [0.12, 0.8]]), man2 = line([[0, 0.67], [0.08, 0.61]]);
  return (x, y) => {
    const [u, v] = warp(x, y, 5, 0.05, 1), d = inside(u, v), q = loop(u, v), r = hypot(x, y), f = fbm(u, v, 6, 2), wisps = threads(u, v, 4, 3, 3);
    const body = step(-0.05, 0.1, d), rim = (bell((d - 0.015) / 0.035) * (0.5 + f) + 0.5 * bell((d - 0.07) / 0.02) * f) * (0.25 + 1.3 * step(0.35, 0.65, fbm(u, v, 3, 9))) * (1.25 - 0.9 * step(0.1, 0.5, r)), core = spot(u, v, 0.0, 0.0, 0.13, 0.11) + 0.5 * spot(u, v, 0.05, -0.04, 0.2, 0.17);
    const folds = step(0.4, 0.75, fbm(u, v, 9, 5)), patch = step(0.35, 0.8, fbm(u, v, 5, 6)) * spot(x, y, 0.22, -0.24, 0.2, 0.15);
    const m43 = spot(u, v, -0.07, 0.155, 0.055), halo = bell(max(0, -d) / 0.13) * (d < 0 ? 1 : 0.4);
    const run = spot(u, v, 0, 0.7, 0.16, 0.1), runner = bell(man(u, v).d / 0.018) + bell(man2(u, v).d / 0.014);
    const lane = bell(bay(u, v).d / 0.05) * step(1.02, 0.8, bay(u, v).s) + 0.7 * bell(gap(u, v).d / 0.016);
    const k = clamp(1 - 0.85 * lane);
    const rgb = light([WHITE, 1.5 * spot(u, v, 0.005, 0, 0.05)], [ROSE, 1.3 * core * (0.7 + 0.6 * f)], [TEAL, 0.35 * spot(u, v, 0.02, -0.02, 0.1)], [WHITE, 0.9 * bell(bar(x, y).d / 0.012)], [PINK, 0.62 * rim * (1 - 0.35 * step(0, 0.5, r))],
      [MAUVE, 0.3 * body * (0.45 + 0.8 * wisps) * (1 - 0.7 * patch)], [RED, 0.35 * body * f * (1 - 0.6 * patch)], [PINK, 0.3 * body * folds * (1 - step(0.1, 0.45, r))], [RED, 0.16 * halo * (0.4 + f + wisps)], [BLUE, 0.08 * halo]).map((c) => c * k);
    const more = light([PINK, 0.75 * m43 * (1 - 0.6 * bell((x + 0.11) / 0.02))], [BLUE, 0.4 * run * (0.5 + f) * (1 - 0.8 * clamp(runner))], [ICE, 0.35 * spot(u, v, -0.02, 0.69, 0.06) * (1 - clamp(runner))], [RED, 0.13 * spot(x, y, 0, 0.68, 0.25, 0.17) * f]);
    // The gas lines a bowl open towards us, with the hot stars in its mouth; dark gas hangs in front on one side.
    return out(rgb.map((c, i) => c + more[i]), 0.5 * clamp(lane) + 0.15 * patch, mix(0.32 - 1.5 * hypot(x - 0.08, y + 0.14) ** 2, 0.1, step(0.3, 0.5, y)) + 0.3 * lumpy(x, y, 8), 0.07 + 0.16 * spot(x, y, 0.05, -0.1, 0.3) + 0.08 * f);
  };
})();

const flame = (() => {
  const trunk = lane([[0.12, -0.34], [0.11, -0.14], [0.1, -0.02], [0.08, 0.12], [0.05, 0.34]], 0.1, 0.018, 1);
  const twigs = [[[0.1, -0.1], [0, 0], [-0.16, 0.1]], [[0.1, -0.14], [-0.02, -0.12], [-0.22, -0.05]], [[0.1, -0.03], [0.17, 0.08], [0.23, 0.26]], [[0.09, 0.05], [0.0, 0.15], [-0.06, 0.32]], [[0.12, -0.14], [0.22, -0.08], [0.37, 0.05]], [[0.08, 0.12], [0.13, 0.22], [0.13, 0.4]], [[0, 0], [-0.05, 0.11], [-0.17, 0.24]]].map((p, i) => lane(p, 0.042, 0.016, i + 2));
  return (x, y) => {
    const [u, v] = warp(x, y, 6, 0.045, 11), f = fbm(u, v, 5, 12), a = atan2(v + 0.2, u - 0.1), rays = fbm(a * 1.6, hypot(u - 0.1, v + 0.2) * 1.2, 4, 13);
    const fan = step(1.25, 0.2, oval(u, v, 0.07, 0.02, 0.42, 0.38) + 1.1 * (rays - 0.5) + 0.8 * lumpy(x, y, 15, 5)) * step(-0.42, -0.14, v), glow = fan * (0.35 + 1.1 * rays) * (0.6 + 0.7 * f);
    let dark = trunk(x, y) * 1.15;
    for (const t of twigs) dark += 0.75 * t(x, y);
    const k = 1 - 0.9 * clamp(dark);
    return out(light([CREAM, 0.55 * glow * spot(x, y, 0.08, -0.02, 0.22) * k], [GOLD, 0.75 * glow * k], [ORANGE, 0.5 * glow * k], [RED, 0.14 * spot(x, y, 0.06, 0.05, 0.5, 0.45) * (0.3 + f) * (0.4 + 0.6 * k)]), 0.75 * clamp(dark), 0.15 * lumpy(x, y, 14) - 0.1 * clamp(dark), 0.2 + 0.1 * f);
  };
})();

const northAmerica = (() => {
  const land = area([[-0.17, 0.72], [-0.34, 0.5], [-0.62, 0.3], [-0.82, 0.12], [-0.62, 0.0], [-0.5, -0.16], [-0.49, -0.32], [-0.38, -0.49], [-0.2, -0.57], [-0.14, -0.46], [-0.24, -0.34], [-0.27, -0.18], [-0.18, -0.13], [-0.08, -0.2], [-0.02, -0.1], [0.04, 0.06], [0.16, 0.22], [0.2, 0.4], [0.06, 0.55], [-0.04, 0.56]]);
  const bird = area([[0.22, -0.14], [0.34, 0.02], [0.46, 0.15], [0.53, 0.06], [0.54, -0.06], [0.72, -0.12], [0.74, -0.3], [0.62, -0.46], [0.44, -0.48], [0.34, -0.4], [0.26, -0.28]]);
  const wall = strands([[-0.43, -0.2], [-0.44, -0.3], [-0.38, -0.42], [-0.28, -0.46], [-0.21, -0.55]], { n: 6, spread: 0.026, w: 0.009, s: 21, broken: 0.3, taper: 0.1 }), beak = strands([[0.33, 0.04], [0.45, 0.14], [0.49, 0.02], [0.5, -0.12]], { n: 3, spread: 0.014, w: 0.01, s: 22, broken: 0.2 });
  const channel = lane([[-0.22, -0.2], [0.0, -0.32], [0.17, -0.33], [0.2, -0.1], [0.23, 0.12], [0.36, 0.28], [0.6, 0.42]], 0.13, 0.1, 29);
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.06, 23), d = land(u, v), e = bird(u, v), f = fbm(u, v, 4, 24), g = fbm(u, v, 9, 25), hole = step(0.5, 0.72, fbm(u, v, 6, 26));
    const a = step(-0.03, 0.09, d) * (0.35 + 0.9 * f) * (1 - 0.5 * hole), b = step(-0.03, 0.06, e) * (0.35 + 0.9 * f) * (1 - 0.55 * hole);
    const faint = 0.22 * step(0.4, 0.7, fbm(u, v, 3, 27)) * spot(x, y, 0, 0, 0.62) * (1 - step(0, 0.1, max(d, e)));
    const gulf = clamp(channel(x, y) + spot(u, v, -0.06, -0.33, 0.13, 0.12) + spot(u, v, 0.12, -0.42, 0.16, 0.13) + 0.8 * spot(u, v, 0.13, -0.08, 0.1, 0.16));
    return out(light([RED, 0.62 * a + 0.5 * b + faint * (1 - gulf)], [ROSE, 0.28 * a * g * 1.4 + 0.2 * b * g], [PINK, 0.5 * wall(u, v) + 0.45 * beak(u, v)], [TEAL, 0.1 * a * spot(x, y, -0.15, 0.1, 0.35)]).map((c) => c * (1 - 0.8 * gulf)), 0.6 * gulf * (0.5 + f), 0.45 * lumpy(x, y, 28, 2) - 0.12 * gulf + 0.15 * x, 0.14 + 0.16 * f);
  };
})();

const california = inWider(1.4, (() => {
  const mid = path([[-1.25, -1.2], [-0.95, -0.8], [-0.55, -0.42], [-0.15, -0.08], [0.2, 0.14], [0.55, 0.28], [1, 0.32], [1.3, 0.34]]);
  const top = strands([[-0.5, -0.32], [-0.05, 0.08], [0.25, 0.31], [0.55, 0.42], [0.95, 0.43], [1.2, 0.4]], { n: 6, spread: 0.05, w: 0.018, s: 31, broken: 0.3 }), low = strands([[-0.35, -0.3], [0.05, -0.04], [0.3, -0.06], [0.55, 0.07], [0.95, 0.18], [1.2, 0.28]], { n: 5, spread: 0.05, w: 0.016, s: 33, broken: 0.32 });
  const across = strands([[0, 0], [0.22, 0.12], [0.4, 0.2], [0.75, 0.3]], { n: 6, spread: 0.09, w: 0.016, s: 35, broken: 0.42 });
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.05, 36), q = mid(u, v), f = fbm(u, v, 5, 37), g = threads(u, v, 4, 38, 3), wide = mix(0.18, 0.25, step(0.4, 0.75, q.s)), k = bell((q.d / wide) ** 1.5) * mix(0.15, 1, step(0.15, 0.65, q.s)) * step(1, 0.8, q.s);
    return out(light([RED, 0.55 * k * (0.3 + f + 0.5 * g) + 0.45 * top(u, v) + 0.4 * low(u, v)], [PINK, 0.35 * top(u, v) + 0.3 * low(u, v) + 0.35 * across(u, v)], [RED, 0.1 * spot(x, y, 0.1, 0.05, 0.8, 0.4, 35) * f]), 0, 0.3 * lumpy(x, y, 39, 2) + 0.15 * (q.side * q.d) / wide, 0.14 + 0.1 * f);
  };
})());

const rosette = (() => {
  const trunks = [[[0.02, 0.5], [0.03, 0.36], [0.1, 0.24]], [[0.1, 0.42], [0.06, 0.34], [0.12, 0.29]], [[0.5, 0.16], [0.38, 0.07], [0.3, 0.05]], [[0.42, 0.28], [0.33, 0.18], [0.3, 0.1]], [[-0.36, 0.0], [-0.3, -0.13], [-0.26, -0.2]], [[-0.52, -0.06], [-0.4, -0.04], [-0.36, -0.12]]].map((p) => path(p));
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.09, 41), r = hypot(u - 0.02, v * 1.02), a = atan2(v, u), f = fbm(u, v, 5, 42), petals = fbm(cos(a) * 2.2, sin(a) * 2.2, 1.5, 43), edge = 0.62 + 0.36 * (petals - 0.5);
    const ring = step(0.14, 0.3, r) * step(edge + 0.16, edge - 0.14, r), bright = bell((r - 0.36) / 0.13) * (0.75 + 0.5 * step(-0.4, 0.5, (y + x * 0.3) / (r + 0.01))), crest = bell((r - edge + 0.06) / 0.05) * step(0.35, 0.65, fbm(u, v, 4, 44));
    let dark = 0; for (const t of trunks) dark += bell(t(u, v).d / 0.017) * (0.6 + 0.6 * f);
    const gaps = step(0.52, 0.72, fbm(u, v, 5, 45)), k = (1 - 0.85 * clamp(dark)) * (1 - 0.45 * gaps);
    return out(light([RED, ring * (0.35 + 0.5 * f) * k + 0.4 * crest * k], [PINK, 0.8 * bright * ring * (0.3 + f) * k], [TEAL, 0.24 * bell((r - 0.28) / 0.16) * k + 0.1 * bell(r / 0.35)], [RED, 0.14 * bell(r / 0.6) * f]), 0.5 * clamp(dark) * step(0.12, 0.25, r), 0.5 * lumpy(x, y, 46, 2), mix(0.5, 0.2, step(0.2, 0.75, r)));
  };
})();

const lagoon = (() => {
  const main = lane([[0.06, -0.16], [-0.04, -0.07], [-0.1, 0.03], [-0.12, 0.16], [-0.22, 0.42]], 0.022, 0.05, 50), side = lane([[-0.11, 0.1], [-0.2, 0.06], [-0.36, 0.1]], 0.022, 0.02, 51);
  const body = area([[-0.52, 0.36], [-0.3, 0.32], [-0.08, 0.38], [0.1, 0.34], [0.26, 0.16], [0.2, -0.04], [0.06, -0.2], [-0.16, -0.24], [-0.38, -0.2], [-0.52, -0.06], [-0.58, 0.14]]);
  const west = strands([[0.1, 0.36], [0.24, 0.5], [0.38, 0.4], [0.52, 0.28], [0.48, 0.1]], { n: 7, spread: 0.06, w: 0.012, s: 51, broken: 0.4 }), south = strands([[-0.54, -0.04], [-0.4, -0.18], [-0.2, -0.24], [0.02, -0.21]], { n: 3, spread: 0.02, w: 0.012, s: 52, broken: 0.3 });
  return (x, y) => {
    const [u, v] = warp(x, y, 5, 0.06, 53), d = body(u, v), f = fbm(u, v, 5, 54), g = threads(u, v, 4, 55, 3), b = step(-0.05, 0.14, d), dark = clamp(main(x, y) + 0.7 * side(x, y) + 0.6 * step(0.58, 0.72, fbm(u, v, 8, 56)) * b);
    const k = 1 - 0.85 * dark;
    return out(light([RED, 0.6 * b * (0.3 + f) * k + 0.2 * west(u, v) + 0.4 * south(u, v)], [PINK, 0.65 * b * spot(u, v, -0.14, 0.06, 0.3, 0.2) * (0.5 + g + f) * k], [WHITE, 1.1 * spot(u, v, 0.0, 0.01, 0.06, 0.045) * k + 0.4 * spot(u, v, -0.2, 0.05, 0.1) * k], [TEAL, 0.2 * spot(x, y, -0.08, 0.05, 0.18)], [RED, 0.2 * spot(x, y, -0.02, 0.1, 0.65, 0.42) * (f + 0.4 * g)]), 0.6 * dark, 0.18 + 0.4 * lumpy(x, y, 57, 2) - 0.25 * dark - 0.3 * hypot(x + 0.1, y), 0.12 + 0.18 * b * f);
  };
})();

const trifid = (() => {
  const c = [0.07, -0.22], lanes = [[c, [0.14, -0.11], [0.22, -0.18], [0.36, -0.15]], [c, [-0.04, -0.14], [-0.2, -0.18], [-0.34, -0.13]], [c, [0.05, -0.31], [0.0, -0.41], [-0.03, -0.54]], [[0.14, -0.11], [0.16, -0.24], [0.21, -0.36]]].map((p, i) => lane(p, i === 3 ? 0.018 : 0.028, i === 3 ? 0.014 : 0.04, 60 + i));
  return (x, y) => {
    const [u, v] = warp(x, y, 6, 0.05, 61), f = fbm(u, v, 5, 62), r = hypot(u - 0.02, v + 0.21), ball = step(0.34, 0.17, r), s = hypot(u + 0.02, v - 0.2), g = fbm(u, v, 3.5, 63);
    let dark = 0; for (const l of lanes) dark += l(x, y); dark = clamp(dark);
    const k = 1 - 0.82 * dark * step(0.42, 0.26, r), blue = step(0.5, 0.12, s) * step(0.3, 0.62, g + 0.18 * (1 - s)), halo = bell(r / 0.55) * step(0.35, 0.65, g) * (1 - ball);
    return out(light([RED, 0.75 * ball * (0.5 + f) * k], [PINK, 0.7 * spot(u, v, 0.05, -0.22, 0.17) * (0.6 + f) * k], [WHITE, 0.6 * spot(u, v, 0.07, -0.24, 0.05) * k], [BLUE, 0.6 * blue * (0.4 + f) + 0.36 * halo], [ICE, 0.45 * spot(u, v, 0.0, 0.1, 0.1, 0.08) * (0.5 + f)]), 0.7 * dark * step(0.5, 0.3, r) + 0.12 * blue, 0.15 * (1 - ball) + mix(0.3, 0.1, ball) * lumpy(x, y, 64), 0.14 + 0.16 * ball);
  };
})();

const eagle = (() => {
  const edge = path([[-0.42, 0.34], [-0.28, 0.24], [-0.14, 0.13], [0.02, 0.11], [0.16, 0.1], [0.36, -0.08], [0.62, -0.2], [0.78, -0.4]]), wing = strands([[0.3, -0.08], [0.55, -0.2], [0.63, -0.34], [0.5, -0.52], [0.36, -0.62]], { n: 6, spread: 0.07, w: 0.02, s: 71, broken: 0.35 }), left = strands([[-0.36, 0.28], [-0.55, 0.14], [-0.66, -0.08], [-0.5, -0.3], [-0.3, -0.45]], { n: 6, spread: 0.09, w: 0.025, s: 72, broken: 0.4 });
  // The Pillars of Creation, pointing at the young cluster, and the Spire.
  const pillars = [[[-0.05, -0.15], [-0.035, -0.1], [-0.014, -0.05]], [[-0.016, -0.155], [-0.004, -0.115], [0.008, -0.08]], [[0.012, -0.16], [0.02, -0.135], [0.029, -0.112]], [[-0.2, -0.01], [-0.16, 0.025], [-0.11, 0.05]]].map((p) => path(p));
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.06, 73), q = edge(u, v), side = -q.side * q.d, f = fbm(u, v, 5, 74), g = threads(u, v, 4, 75, 3), below = step(-0.02, 0.06, side);
    const [pu, pv] = warp(x, y, 14, 0.008, 76); let dark = 0, lit = 0; for (const p of pillars) { const z = p(pu, pv), w = mix(0.016, 0.009, z.s); dark += step(w, w * 0.5, z.d); lit += bell((z.d - w) / 0.008) * step(0.2, 1, z.s); } dark = clamp(dark);
    const wide = spot(u, v, -0.06, -0.14, 0.55, 0.42, -20) * below, core = spot(u, v, -0.03, -0.04, 0.22, 0.17, -30) * mix(0.25, 1, below), k = 1 - 0.9 * dark;
    const knob = bell((hypot(u - 0.1, v - 0.25) - 0.05) / 0.025);
    return out(light([RED, 0.5 * wide * (0.2 + 1.2 * f) * k + 0.35 * wing(u, v) + 0.25 * left(u, v) + 0.3 * knob], [ORANGE, 0.45 * wide * g * k + 0.5 * bell(side / 0.03) * spot(x, y, -0.05, 0.1, 0.35) * f], [ROSE, 0.95 * core * (0.5 + f) * k], [TEAL, 0.35 * spot(u, v, 0.0, 0.0, 0.16) * k], [GOLD, 0.5 * clamp(lit) * (1 - dark)]), 0.8 * dark + 0.4 * step(0.02, -0.04, side) * spot(x, y, 0.2, 0.18, 0.35, 0.22) * f, 0.15 - 0.4 * hypot(x, y + 0.05) ** 2 + 0.35 * lumpy(x, y, 77, 2) - 0.1 * dark, 0.1 + 0.15 * wide + 0.08 * f);
  };
})();

const omega = (() => {
  // The bright bar is the swan's body, the hook at its western end the neck.
  const bar = path([[-0.72, -0.22], [-0.4, -0.1], [-0.1, 0.02], [0.14, 0.15]]), neck = path([[0.1, 0.14], [0.24, 0.16], [0.3, 0.04], [0.25, -0.1], [0.16, -0.17]]);
  return (x, y) => {
    const [u, v] = warp(x, y, 5, 0.07, 81), f = fbm(u, v, 5, 82), g = threads(u, v, 4, 83, 3), b = bar(u, v), n = neck(u, v), dark = clamp(spot(u, v, 0.11, -0.05, 0.075, 0.06) + 0.8 * step(0.55, 0.7, fbm(u, v, 7, 84)) * step(0.02, 0.3, u)), west = step(0.5, 0.25, u + 0.12 * lumpy(x, y, 85, 6));
    const cloud = spot(u, v, -0.38, 0.05, 0.6, 0.5) * west, k = 1 - 0.85 * dark;
    return out(light([RED, 0.55 * cloud * (0.1 + 1.2 * f) * k + 0.5 * spot(u, v, -0.22, -0.24, 0.22, 0.14) * step(0.35, 0.6, f) * k], [PINK, 0.9 * bell(b.d / 0.13) * (0.4 + f) * k + 0.75 * bell(n.d / 0.045) * (0.5 + f)], [WHITE, 0.8 * bell(b.d / 0.06) * step(0.25, 0.75, b.s) * (0.5 + 0.8 * f)], [ORANGE, 0.35 * cloud * g * k]), 0.7 * dark * west, 0.25 * lumpy(x, y, 86, 2) + 0.1 * u, 0.13 + 0.15 * cloud);
  };
})();

const carina = inWider(1.3, (() => {
  const laneE = lane([[-0.12, -0.08], [-0.24, 0.01], [-0.42, 0.06], [-0.7, 0.24]], 0.06, 0.1, 90), laneS = lane([[-0.12, -0.08], [-0.13, -0.25], [-0.16, -0.5]], 0.05, 0.03, 91), laneW = lane([[-0.12, -0.08], [0.02, 0.04], [0.16, 0.17], [0.3, 0.3], [0.56, 0.52]], 0.035, 0.1, 92);
  const plume = path([[0.0, 0.42], [0.02, 0.66], [0.14, 0.88], [0.3, 0.92], [0.38, 0.76], [0.3, 0.58], [0.14, 0.5]], true), cave = path([[0.1, -0.06], [0.24, -0.02], [0.36, -0.16], [0.36, -0.36], [0.22, -0.46], [0.1, -0.36], [0.06, -0.2]], true), leg = path([[-0.06, -0.24], [-0.05, -0.45], [0.06, -0.64], [0.24, -0.78]]), streak = strands([[0.52, -0.97], [0.7, -0.82], [0.95, -0.68]], { n: 5, spread: 0.05, w: 0.025, s: 91, broken: 0.25 });
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.07, 92), f = fbm(u, v, 5, 93), g = threads(u, v, 4, 94, 3), dark = clamp(laneE(x, y) + laneS(x, y) + laneW(x, y) + 0.9 * spot(u, v, 0.06, -0.4, 0.028, 0.05) + 0.5 * step(0.58, 0.72, fbm(u, v, 6, 95)));
    const heart = spot(u, v, -0.12, 0.2, 0.22, 0.2) + 0.9 * spot(u, v, -0.36, -0.22, 0.2, 0.18) + 0.9 * spot(u, v, 0.34, 0.06, 0.2, 0.15) + 0.8 * bell(leg(u, v).d / 0.1), c = cave(u, v), p = plume(u, v), far = spot(x, y, 0, 0.05, 0.75, 0.75), k = 1 - 0.78 * dark, hollow = 1 - 0.65 * spot(u, v, 0.21, -0.22, 0.14, 0.17);
    return out(light([RED, (0.55 * heart * (0.3 + f) + 0.28 * far * (f + 0.6 * g)) * k * hollow + 0.4 * bell(p.d / 0.06) * (0.3 + f) + 0.3 * streak(u, v)], [PINK, 0.5 * heart * (0.4 + f) * k * hollow + 0.45 * bell(c.d / 0.04) * (0.4 + f) * k], [GOLD, 0.55 * spot(u, v, -0.09, 0.1, 0.14, 0.15) * k + 0.16 * heart * g * k], [TEAL, 0.16 * spot(x, y, 0, 0.05, 0.4) * k], [ROSE, 0.7 * spot(u, v, 0.66, 0.87, 0.08) * (0.4 + f)]), 0.65 * dark * step(1.1, 0.6, hypot(x, y)), 0.45 * lumpy(x, y, 96, 2) - 0.1 * dark, 0.16 + 0.24 * clamp(heart) * f);
  };
})());

const heart = (() => {
  const rim = path([[-0.33, -0.06], [-0.43, 0.12], [-0.37, 0.27], [-0.2, 0.26], [-0.06, 0.34], [0.12, 0.36], [0.32, 0.31], [0.4, 0.12], [0.36, -0.14], [0.33, -0.4], [0.16, -0.62], [-0.1, -0.74], [-0.28, -0.62], [-0.35, -0.36]], true);
  const inside = area([[-0.33, -0.06], [-0.43, 0.12], [-0.37, 0.27], [-0.2, 0.26], [-0.06, 0.34], [0.12, 0.36], [0.32, 0.31], [0.4, 0.12], [0.36, -0.14], [0.33, -0.4], [0.16, -0.62], [-0.1, -0.74], [-0.28, -0.62], [-0.35, -0.36]]);
  const tail = strands([[-0.3, -0.05], [-0.5, 0.18], [-0.75, 0.45], [-0.98, 0.72]], { n: 8, spread: 0.07, w: 0.014, s: 101, broken: 0.38, taper: 0.05 }), arm = strands([[-0.34, -0.04], [-0.2, -0.02], [-0.06, 0.04], [0.04, 0.02]], { n: 4, spread: 0.04, w: 0.018, s: 102, broken: 0.3, taper: 0.05 }), neck = strands([[0.34, 0.3], [0.44, 0.4], [0.55, 0.42]], { n: 3, spread: 0.03, w: 0.02, s: 103, broken: 0.2 });
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.06, 104), d = inside(u, v), q = rim(u, v), f = fbm(u, v, 5, 105), g = threads(u, v, 4, 106, 3), uneven = 0.35 + 1.3 * step(0.3, 0.7, fbm(u, v, 3, 110)), shell = (d < 0.02 ? bell((d - 0.02) / 0.03) : bell((d - 0.02) / 0.13)) * (0.05 + 1.1 * f + 0.6 * g) * uneven;
    const head = spot(u, v, 0.58, 0.42, 0.075, 0.065), up = bell((hypot(u - 0.6, v - 0.6) - 0.07) / 0.03);
    return out(light([RED, 0.75 * shell + 0.22 * tail(u, v) + 0.28 * arm(u, v) + 0.35 * neck(u, v) + 0.2 * up + 0.16 * step(-0.15, 0.1, d) * (f + g)], [PINK, 0.4 * bell((d - 0.03) / 0.025) * step(0.4, 0.7, fbm(u, v, 4, 107)) + 0.2 * arm(u, v)], [PINK, 1.0 * head * (0.4 + f)], [ROSE, 0.5 * head], [TEAL, 0.26 * step(0.02, 0.2, d) * (0.4 + 0.8 * f)], [ICE, 0.18 * spot(x, y, 0.0, 0.02, 0.07)]), 0.15 * step(0.55, 0.7, fbm(u, v, 5, 108)) * step(-0.1, 0.1, d), 0.45 * lumpy(x, y, 109, 2), d > 0 ? mix(0.14, 0.45, step(0.03, 0.25, d)) : 0.12);
  };
})();

const soul = (() => {
  const body = [[-0.25, 0.3], [-0.16, 0.4], [0.04, 0.32], [0.28, 0.22], [0.48, 0.1], [0.52, -0.05], [0.42, -0.24], [0.22, -0.36], [-0.04, -0.38], [-0.22, -0.26], [-0.28, -0.04]], headp = [[-0.28, 0.2], [-0.42, 0.34], [-0.62, 0.32], [-0.76, 0.14], [-0.72, -0.06], [-0.54, -0.2], [-0.36, -0.14], [-0.27, 0.02]], a = area(body), b = area(headp);
  const ridge = strands([[-0.3, 0.24], [-0.2, 0.12], [-0.26, -0.06], [-0.22, -0.24]], { n: 4, spread: 0.03, w: 0.016, s: 111, broken: 0.25 }), rim = strands([[0.1, -0.28], [0.26, -0.31], [0.4, -0.22], [0.48, -0.06]], { n: 4, spread: 0.02, w: 0.014, s: 112, broken: 0.2 }), notch = path([[-0.27, 0.36], [-0.25, 0.26], [-0.21, 0.18]]);
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.07, 113), d = a(u, v), e = b(u, v), f = fbm(u, v, 5, 114), g = threads(u, v, 4, 115, 3);
    const shell = (d < 0.03 ? bell((d - 0.03) / 0.035) : bell((d - 0.03) / 0.12)) * (0.05 + f + 0.6 * g) * (0.5 + step(0.3, 0.7, fbm(u, v, 3, 119))), face = step(-0.04, 0.1, e) * (0.35 + f) * (1 - 0.45 * step(0.5, 0.7, fbm(u, v, 6, 116))), dark = clamp(bell(notch(u, v).d / 0.035));
    return out(light([RED, (0.7 * shell + 0.6 * face + 0.14 * step(-0.1, 0.1, max(d, e)) * (f + g)) * (1 - 0.7 * dark)], [PINK, 0.6 * ridge(u, v) + 0.6 * rim(u, v) + 0.45 * spot(u, v, 0.33, -0.53, 0.04)], [TEAL, 0.3 * step(0.04, 0.22, d) * (0.4 + f) + 0.1 * step(0.05, 0.2, e)]), 0.4 * dark, 0.4 * lumpy(x, y, 117, 2), d > 0 ? mix(0.15, 0.35, step(0.03, 0.2, d)) : 0.2);
  };
})();

const cone = (() => {
  const axis = path([[-0.12, -0.33], [-0.155, -0.46], [-0.2, -0.64]]);
  return (x, y) => {
    const [u, v] = warp(x, y, 5, 0.06, 121), [cu, cv] = warp(x, y, 12, 0.012, 122), q = axis(cu, cv), f = fbm(u, v, 5, 123), g = threads(u, v, 4, 124, 3), w = mix(0.018, 0.1, q.s), dark = 0.85 * step(w, w * 0.5, q.d) * step(1, 0.4, q.s), lit = bell((q.d - w) / 0.016) * step(0.75, 0.1, q.s);
    const red = spot(u, v, -0.02, -0.08, 0.48, 0.62), fur = spot(u, v, 0.2, 0.42, 0.16, 0.14), lanes = step(0.52, 0.68, fbm(u, v, 5, 125));
    return out(light([RED, 0.5 * red * (0.1 + f + 0.4 * g) * (1 - dark) * (1 - 0.5 * lanes) + 0.25 * spot(x, y, -0.14, -0.4, 0.25) * (1 - dark)], [PINK, 0.8 * lit + 0.4 * spot(x, y, -0.11, -0.28, 0.07)], [BLUE, 0.75 * fur * (0.2 + f + 0.6 * g) + 0.3 * spot(x, y, 0.02, 0.68, 0.2)], [ICE, 0.3 * spot(u, v, 0.17, 0.46, 0.07) * (0.5 + f)]), 0.85 * dark + 0.2 * lanes * red, dark > 0.3 ? -0.05 : 0.2 + 0.3 * lumpy(x, y, 126, 2), dark > 0.3 ? 0.1 : 0.16 + 0.1 * f);
  };
})();

const veil = (() => {
  const S = (p, o) => strands(p, o);
  // Only broken pieces of the shell glow: the Eastern Veil, Pickering's Triangle, the Western Veil, and faint tatters in the south.
  const east = [S([[-0.38, 0.67], [-0.55, 0.6], [-0.68, 0.47], [-0.76, 0.32], [-0.8, 0.24]], { n: 7, spread: 0.028, w: 0.0075, s: 131, broken: 0.28, taper: 0.05 }), S([[-0.8, 0.28], [-0.77, 0.16], [-0.72, 0.06], [-0.6, 0.02]], { n: 6, spread: 0.034, w: 0.007, s: 132, broken: 0.3, taper: 0.05 }), S([[-0.79, 0.24], [-0.7, 0.22], [-0.6, 0.23]], { n: 4, spread: 0.02, w: 0.007, s: 133, broken: 0.3 }), S([[-0.75, 0.12], [-0.66, 0.13], [-0.57, 0.1]], { n: 3, spread: 0.02, w: 0.007, s: 134, broken: 0.3 }), S([[-0.7, 0.42], [-0.6, 0.45], [-0.52, 0.53]], { n: 3, spread: 0.02, w: 0.006, s: 135, broken: 0.35 })];
  const west = [S([[0.63, 0.23], [0.655, 0.08], [0.645, -0.06], [0.61, -0.2]], { n: 4, spread: 0.01, w: 0.0065, s: 136, broken: 0.15, taper: 0.1 }), S([[0.64, -0.06], [0.6, -0.2], [0.52, -0.33], [0.42, -0.43]], { n: 7, spread: 0.045, w: 0.0065, s: 137, broken: 0.3, taper: 0.06 }), S([[0.64, -0.05], [0.58, -0.22], [0.47, -0.3]], { n: 4, spread: 0.03, w: 0.006, s: 138, broken: 0.35 })];
  const wedge = [S([[0.2, 0.62], [0.32, 0.64], [0.46, 0.6]], { n: 6, spread: 0.035, w: 0.008, s: 139, broken: 0.36, taper: 0.05 }), S([[0.24, 0.58], [0.3, 0.42], [0.27, 0.2], [0.24, 0.02], [0.2, -0.25]], { n: 7, spread: 0.04, w: 0.0065, s: 140, broken: 0.36, taper: 0.06 }), S([[0.46, 0.58], [0.36, 0.45], [0.31, 0.25], [0.27, 0.05]], { n: 6, spread: 0.04, w: 0.0065, s: 141, broken: 0.36, taper: 0.06 }), S([[0.3, 0.6], [0.33, 0.45], [0.29, 0.2]], { n: 5, spread: 0.045, w: 0.007, s: 142, broken: 0.36 })];
  const faint = [S([[0.1, 0.76], [0.04, 0.64], [-0.06, 0.56], [-0.12, 0.46]], { n: 6, spread: 0.05, w: 0.009, s: 143, broken: 0.42 }), S([[0.1, 0.72], [0.05, 0.5], [0.0, 0.3]], { n: 2, spread: 0.02, w: 0.005, s: 144, broken: 0.4 }), S([[0.22, 0.02], [0.21, -0.2], [0.2, -0.45]], { n: 5, spread: 0.06, w: 0.005, s: 145, broken: 0.42 }), S([[0.34, 0.0], [0.4, -0.25], [0.38, -0.5]], { n: 4, spread: 0.05, w: 0.006, s: 146, broken: 0.45 }), S([[0.02, -0.6], [0.12, -0.6], [0.24, -0.54]], { n: 5, spread: 0.035, w: 0.009, s: 147, broken: 0.4 }), S([[-0.3, -0.55], [-0.25, -0.72], [-0.16, -0.86], [-0.07, -0.97]], { n: 4, spread: 0.02, w: 0.008, s: 148, broken: 0.25, taper: 0.05 }), S([[-0.02, -0.5], [0.1, -0.36], [0.16, -0.1]], { n: 4, spread: 0.07, w: 0.005, s: 149, broken: 0.5 })];
  const all = (list, x, y) => list.reduce((t, f) => t + f(x, y), 0);
  return (x, y) => {
    const [u, v] = warp(x, y, 9, 0.02, 150), e = all(east, u, v), w = all(west, u, v), p = all(wedge, u, v), t = all(faint, u, v), [a, b] = [u + 0.012, v + 0.006], e2 = all(east, a, b), w2 = all(west, u - 0.012, v), p2 = all(wedge, a, b), r = hypot(x + 0.06, y + 0.02);
    // Blue-green oxygen runs just outside red hydrogen.
    const z = sqrt(max(0, 0.8 * 0.8 - r * r)), front = clamp((fbm(x, y, 2, 151) - 0.5) * 12 - (x > 0 ? step(0.05, 0.3, x) * 2 : 0), -1, 1);
    return out(light([RED, 0.85 * e + 0.5 * w + 0.75 * p + 0.45 * t], [PINK, 0.25 * e + 0.2 * w], [TEAL, 0.75 * e2 + 0.95 * w2 + 0.45 * p2 + 0.16 * t], [ICE, 0.25 * w2], [RED, 0.03 * spot(x, y, 0, 0, 0.75) * fbm(x, y, 4, 152)], [TEAL, 0.04 * (spot(x, y, -0.68, 0.32, 0.18, 0.3) + spot(x, y, 0.6, -0.1, 0.1, 0.3) + spot(x, y, 0.3, 0.35, 0.14, 0.32))]), 0, front * z * 0.95, mix(0.11, 0.2, step(0.55, 0.8, r)));
  };
})();

const crab = (x, y) => {
  const [u, v] = warp(x, y, 5, 0.08, 161), o = oval(u, v, -0.05, 0.02, 0.8, 0.54, 38), f = fbm(u, v, 5, 162), net = threads(x, y, 4.5, 163, 5) + 0.8 * threads(x, y, 7, 164, 5), shell = step(1.08, 0.82, o), bays = 1 - clamp(0.95 * spot(u, v, -0.5, -0.08, 0.17, 0.09, 10) + 0.55 * spot(u, v, 0.46, 0.06, 0.14, 0.09)), cage = net * shell * (0.35 + 0.9 * step(0.15, 0.85, o)) * bays;
  // The blue inside glows from electrons flung out by the spinning star; the cage is the star's own gas.
  const s = spot(u, v, 0.02, 0.05, 0.36, 0.26, 50) + 0.6 * spot(u, v, -0.12, -0.14, 0.22, 0.14, 30) + 0.5 * spot(u, v, 0.18, 0.24, 0.2, 0.16);
  return out(light([ICE, 0.7 * s * (0.6 + 0.7 * f) * bays], [BLUE, 0.4 * bays * shell * (1 - 0.6 * o) * (0.5 + f)], [ORANGE, 1.1 * cage], [RED, 0.55 * cage * step(0.4, 0.9, o)], [TEAL, 0.35 * bays * net * shell * step(0.4, 0.65, fbm(x, y, 3, 165))]), 0, (fbm(x, y, 5, 166) - 0.5) * 1.7 * sqrt(max(0, 1 - o * o)) * 0.5, 0.16 + 0.3 * (1 - step(0.3, 1, o)));
};

const vela = (() => {
  const S = (p, n, sp, s) => strands(p, { n, spread: sp, w: 0.007, s, broken: 0.36 });
  const arcs = [S([[-0.24, 0.66], [-0.06, 0.74], [0.12, 0.68], [0.24, 0.56]], 4, 0.03, 171), S([[0.02, 0.6], [0.04, 0.4], [0.12, 0.22], [0.2, 0.08]], 4, 0.04, 172), S([[0.02, 0.34], [0.18, 0.44], [0.32, 0.36], [0.38, 0.18], [0.3, 0.0]], 5, 0.03, 173), S([[0.06, 0.1], [0.2, 0.02], [0.26, -0.12], [0.16, -0.22]], 4, 0.03, 174), S([[-0.24, 0.62], [-0.22, 0.4], [-0.26, 0.16], [-0.24, -0.02]], 4, 0.03, 175), S([[0.42, 0.1], [0.4, -0.12], [0.3, -0.32]], 4, 0.04, 176), S([[0.6, -0.6], [0.75, -0.5], [0.9, -0.4]], 3, 0.03, 177), S([[-0.75, -0.18], [-0.6, -0.04], [-0.42, 0.02]], 4, 0.04, 178), S([[-0.5, -0.5], [-0.28, -0.42], [-0.06, -0.48], [0.14, -0.6]], 5, 0.05, 179), S([[-0.82, 0.26], [-0.72, 0.42], [-0.56, 0.56]], 3, 0.03, 180), S([[-0.9, -0.2], [-0.9, -0.1], [-0.88, 0.0]], 3, 0.008, 181), S([[-0.1, 0.0], [-0.02, -0.16], [0.0, -0.32]], 4, 0.05, 182)];
  return (x, y) => {
    const [u, v] = warp(x, y, 7, 0.035, 183); let a = 0, b = 0; arcs.forEach((s, i) => { a += s(u, v) * (i < 6 ? 1 : 0.7); b += s(u + 0.012, v - 0.008) * (i < 6 ? 1 : 0.7); });
    const f = fbm(u, v, 4, 184), r = hypot(x, y), z = sqrt(max(0, 0.85 * 0.85 - r * r));
    return out(light([RED, 0.7 * a + 0.16 * spot(x, y, -0.1, -0.5, 0.7, 0.4) * step(0.35, 0.7, f) + 0.05 * spot(x, y, 0, 0, 0.8) * f], [TEAL, 0.5 * b], [ICE, 0.45 * b], [BLUE, 0.07 * spot(x, y, 0.15, 0.2, 0.5) * f]), 0, clamp((fbm(x, y, 2, 185) - 0.5) * 12, -1, 1) * z * 0.9, mix(0.11, 0.18, step(0.5, 0.85, r)));
  };
})();

const helix = (x, y) => {
  // Two rings at a steep angle to each other, which together look like one coil.
  const [u, v] = warp(x, y, 5, 0.025, 191), a = atan2(v, u), inner = oval(u, v, 0, 0, 0.36, 0.32, 20), outer = oval(u, v, 0.02, 0.03, 0.52, 0.4, 40), knots = fbm(a * 5, hypot(u, v) * 2.2, 3, 192), f = fbm(u, v, 6, 193);
  const one = bell((inner - 1) / 0.16), two = bell((outer - 1) / 0.14) * (0.55 + 0.45 * cos(2 * (a - 0.4))), arc = bell((hypot(u + 0.02, v) - 0.8) / 0.025) * step(0.3, 0.9, cos(a - 2.4)), spokes = 0.45 + 1.1 * knots;
  return out(light([TEAL, 0.5 * step(1.1, 0.55, inner) * (0.75 + 0.35 * f) + 0.25 * one], [BLUE, 0.12 * step(1, 0.3, inner)], [ORANGE, 0.75 * one * spokes + 0.45 * two * spokes], [RED, 0.6 * bell((inner - 1.12) / 0.14) * spokes + 0.55 * two * spokes + 0.12 * arc + 0.07 * bell(hypot(u, v) / 0.65)], [PINK, 0.25 * one * step(0.5, 0.8, knots)]), 0, 0.35 * sin(a - 0.6) * step(0.8, 1.4, outer + 0.35), mix(0.34, 0.16, step(0.8, 1.35, inner)));
};
const ring = (x, y) => {
  const [u, v] = warp(x, y, 5, 0.03, 201), a = atan2(v, u), o = oval(u, v, 0, 0, 0.6, 0.45, 150), f = fbm(u, v, 6, 202), t = threads(u, v, 5, 203, 3), petals = 0.5 + 0.5 * cos(a * 7 + 3 * fbm(u, v, 3, 204)), r = hypot(x, y);
  return out(light([[0.2, 0.55, 0.95], 0.5 * bell(o / 0.62)], [TEAL, 0.85 * bell((o - 0.68) / 0.2) * (0.6 + 0.6 * f)], [GOLD, 0.95 * bell((o - 0.88) / 0.11) * (0.5 + f)], [RED, 0.85 * bell((o - 1.03) / 0.1) * (0.5 + 0.8 * f + 0.4 * t)], [RED, 0.1 * step(1, 1.1, o) * bell((r - 0.72) / 0.16) * (0.4 + petals)]), 0, 0, mix(0.6, 0.22, step(0.35, 1.05, o)));
};
const dumbbell = (x, y) => {
  // A barrel seen from the side: its bright ends make the dumbbell, its faint sides the ears.
  const [u, v] = warp(x, y, 5, 0.035, 211), c = cos(0.46), s = sin(0.46), X = u * c + v * s, Y = -u * s + v * c, whole = oval(X, Y, 0, 0, 0.62, 0.5), waist = abs(X) / (0.17 + 0.62 * Y * Y + 0.22 * abs(Y)), f = fbm(u, v, 5, 212), t = threads(u, v, 4, 213, 3), disc = step(1.06, 0.92, whole), lobes = step(1.25, 0.6, waist) * disc;
  return out(light([TEAL, 0.55 * lobes * (0.55 + 0.6 * f) + 0.28 * disc * (0.5 + 0.6 * t)], [ICE, 0.2 * lobes * (0.5 + f)], [RED, 0.75 * lobes * step(0.25, 0.5, abs(Y)) * (0.25 + f + 0.5 * t) + 0.45 * bell((whole - 0.98) / 0.06) * step(0.2, 0.48, abs(Y)) + 0.16 * bell((whole - 0.97) / 0.06)], [PINK, 0.35 * bell((waist - 0.95) / 0.16) * disc * f], [BLUE, 0.18 * disc * (1 - lobes)]), 0, 0.1 * lumpy(x, y, 214), 0.16 + 0.34 * sqrt(max(0, 1 - whole * whole)));
};
const north = path([[-0.24, 0.35], [-0.06, 0.4], [0.14, 0.35]]), south = path([[0.0, -0.45], [0.2, -0.43], [0.38, -0.28]]);
const catsEye = (x, y) => {
  const [u, v] = warp(x, y, 6, 0.015, 221), cell = oval(u, v, 0, 0, 0.14, 0.21, 20), e1 = oval(u, v, -0.055, 0.14, 0.36, 0.26, 12), e2 = oval(u, v, 0.08, -0.14, 0.38, 0.31, 12), f = fbm(u, v, 7, 222), r = hypot(x, y);
  // The long way of the inner bubble points to the two tips, upper left and lower right.
  const tip = spot(u, v, -0.19, 0.52, 0.025, 0.06, 20) + spot(u, v, 0.24, -0.55, 0.025, 0.06, 22), caps = bell((north(u, v).d) / 0.022) + bell(south(u, v).d / 0.022); let rings = 0; for (let i = 0; i < 4; i++) rings += bell((r - 0.66 - i * 0.07) / 0.014) * (1 - i * 0.2);
  return out(light([TEAL, 0.4 * bell(cell / 0.9) + 0.9 * bell((cell - 1) / 0.12) + 0.3 * step(1.02, 0.9, min(e1, e2))], [ORANGE, 0.6 * (bell((e1 - 1) / 0.08) + bell((e2 - 1) / 0.08)) * (0.5 + f) + 0.6 * caps], [RED, 0.95 * tip + 0.3 * caps], [BLUE, 0.3 * bell(cell / 0.7)], [TEAL, 0.1 * rings]), 0, clamp(0.35 * (y * 0.9 - x * 0.3), -0.3, 0.3), mix(0.3, 0.12, step(0.15, 0.6, r)));
};

const pleiades = (() => {
  // Where the dust drifts past the brightest stars, combed into fine parallel streaks.
  const stars = [[-0.07, 0, 0.13, 0.8], [0.11, -0.13, 0.15, 1.15], [0.2, 0.18, 0.12, 1], [0.35, 0.0, 0.11, 0.75], [0.29, 0.25, 0.08, 0.5], [-0.35, -0.04, 0.09, 0.4]];
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.04, 231), f = fbm(u, v, 3.5, 235), by = clamp(1.3 * spot(x, y, 0.13, -0.2, 0.18, 0.2));
    // Combed one way around Merope, another around the rest.
    const combed = (a, seed) => fbm((u * cos(a) + v * sin(a)) * 0.35, (v * cos(a) - u * sin(a)) * 3 + 0.4 * fbm(u, v, 3, 232), 6, seed), comb = mix(combed(1.85, 233), combed(1.08, 237), by), comb2 = fbm(u * 2.2, v * 0.8, 5, 234);
    let k = 0, near = 0; for (const [cx, cy, r, p] of stars) { k += p * spot(u, v, cx, cy, r); near += p * spot(x, y, cx, cy, 0.035); }
    k += 0.7 * spot(u, v, 0.15, -0.25, 0.12, 0.16, -20) + 0.3 * spot(u, v, 0.1, 0.02, 0.4, 0.3);
    const streak = 0.35 + 0.9 * step(0.35, 0.7, comb) + 0.35 * step(0.45, 0.75, comb2);
    return out(light([BLUE, 0.6 * k * streak * (0.5 + f) + 0.1 * spot(x, y, 0.1, -0.05, 0.7) * step(0.35, 0.7, f)], [ICE, 0.22 * k * streak * step(0.4, 0.7, comb) + 0.35 * near]), 0, 0.25 * lumpy(x, y, 236, 2), 0.1 + 0.12 * f);
  };
})();
const iris = (x, y) => {
  const [u, v] = warp(x, y, 5, 0.07, 241), a = atan2(v + 0.03, u), r = hypot(u, v + 0.03), f = fbm(u, v, 5, 242), petals = fbm(cos(a) * 1.7, sin(a) * 1.7, 2, 243), t = threads(u, v, 4, 244, 3), reach = 0.3 + 0.35 * (petals - 0.4), bloom = step(reach + 0.2, reach * 0.3, r), hole = spot(u, v, 0.4, -0.12, 0.11, 0.09) + 0.7 * spot(u, v, -0.14, -0.1, 0.05, 0.08);
  const dust = step(0.42, 0.68, fbm(u, v, 3, 245)) * step(0.15, 0.45, r) * step(1, 0.6, r);
  return out(light([BLUE, 0.75 * bloom * (0.3 + f + 0.5 * t) * (1 - 0.8 * hole)], [ICE, 0.95 * bell(r / 0.13) + 0.3 * bloom * t], [MAUVE, 0.22 * bell((r - 0.1) / 0.06) * f], [[0.75, 0.6, 0.5], 0.14 * bell((r - 0.5) / 0.22) * (f + t) * (1 - dust)]), 0.7 * dust + 0.5 * hole, 0.2 * lumpy(x, y, 246), 0.12 + 0.2 * bloom);
};
const witch = (() => {
  // The profile looks east, towards Rigel: brow, hooked nose, mouth and chin.
  const face = area([[-0.58, 0.82], [-0.44, 0.88], [-0.26, 0.76], [-0.12, 0.6], [-0.02, 0.36], [0.02, 0.1], [0.1, -0.12], [0.2, -0.34], [0.14, -0.5], [0.02, -0.72], [-0.06, -0.62], [-0.06, -0.4], [-0.12, -0.18], [-0.2, 0.0], [-0.3, 0.12], [-0.42, 0.14], [-0.3, 0.22], [-0.34, 0.38], [-0.28, 0.5], [-0.42, 0.62], [-0.62, 0.7]]);
  return (x, y) => {
    const [u, v] = warp(x, y, 5, 0.06, 251), d = face(u, v), f = fbm(u, v, 5, 252), t = threads(u, v, 4, 253, 3), q = step(-0.03, 0.09, d), lit = bell((d - 0.03) / 0.05) * step(0.05, -0.25, u + 0.35 * v - 0.1);
    return out(light([ICE, (0.42 * q * (2.4 * step(0.32, 0.72, f) * (0.3 + t) + 0.1) + 0.45 * lit * (0.2 + f)) * mix(0.4, 1, step(-0.7, 0.1, v))], [BLUE, 0.35 * q * step(0.3, 0.7, f) + 0.1 * bell(max(0, -d) / 0.15) * f]), 0.3 * q * f, 0.25 * lumpy(x, y, 254, 2), 0.13 + 0.1 * f);
  };
})();
const rho = (() => {
  const rivers = [[[0.06, 0.08], [-0.12, 0.12], [-0.4, 0.2], [-0.7, 0.18], [-1, 0.12]], [[0.02, 0.02], [-0.2, -0.04], [-0.5, -0.14], [-0.8, -0.26], [-1, -0.36]], [[0.06, 0.08], [0.16, 0.12], [0.26, 0.0]]].map((p, i) => lane(p, 0.12, 0.09, 260 + i));
  return (x, y) => {
    const [u, v] = warp(x, y, 4, 0.08, 261), f = fbm(u, v, 4, 262), t = threads(u, v, 3, 263, 3), dark = clamp(rivers.reduce((k, r) => k + r(x, y), 0) + 0.8 * spot(u, v, 0.02, 0.07, 0.15, 0.1) * (0.3 + 1.3 * f)), k = 1 - 0.85 * dark, w = 0.35 + f + 0.5 * t;
    return out(light([BLUE, 0.7 * (spot(u, v, 0.18, 0.33, 0.17, 0.2) + 0.5 * spot(u, v, 0.2, 0.04, 0.08) + 0.65 * spot(u, v, -0.15, -0.18, 0.11)) * w * k], [ICE, 0.3 * spot(u, v, 0.18, 0.34, 0.07) + 0.2 * spot(u, v, -0.15, -0.18, 0.05)], [GOLD, 0.75 * spot(u, v, -0.1, -0.56, 0.26, 0.28) * w * k], [CREAM, 0.3 * spot(x, y, -0.09, -0.59, 0.09)], [RED, 0.42 * spot(u, v, 0.48, -0.33, 0.2, 0.17) * w + 0.13 * spot(x, y, 0.45, -0.5, 0.5, 0.4) * w], [ORANGE, 0.1 * spot(x, y, -0.1, -0.2, 0.6) * f * k], [MAUVE, 0.16 * spot(x, y, 0.05, -0.3, 0.3) * f * k]), 0.6 * dark, 0.35 * lumpy(x, y, 264, 2) - 0.1 * dark, 0.14 + 0.12 * f);
  };
})();

/** By the name each has in src/objects.ts, in the order of the tiles in the picture. */
export const SHAPES = {
  'Orion Nebula': orion, 'Flame Nebula': flame, 'North America Nebula': northAmerica, 'California Nebula': california, 'Rosette Nebula': rosette, 'Lagoon Nebula': lagoon, 'Trifid Nebula': trifid, 'Eagle Nebula': eagle,
  'Omega Nebula': omega, 'Carina Nebula': carina, 'Heart Nebula': heart, 'Soul Nebula': soul, 'Cone Nebula': cone, 'Veil Nebula': veil, 'Crab Nebula': crab, 'Vela Supernova Remnant': vela,
  'Helix Nebula': helix, 'Ring Nebula': ring, 'Dumbbell Nebula': dumbbell, "Cat's Eye Nebula": catsEye, 'Pleiades haze': pleiades, 'Iris Nebula': iris, 'Witch Head Nebula': witch, 'Rho Ophiuchi cloud': rho,
};
