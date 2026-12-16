/** A tilted map of the known sky: a round floor along the plane of the galaxy, with a stem from everything down (or up) to it. */
import { edgeAlong, tint } from './map';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from './math';

/** Perpendicular to the plane of the galaxy, and the way to its middle. */
const POLE: Vec3 = [-0.8676, -0.1981, 0.456], CORE: Vec3 = [-0.0549, -0.8734, -0.4838];

export interface MapThing { pos: Vec3; name: string; kind: 'sun' | 'star' | 'nebula' | 'culture' | 'ai' | 'home' }
export interface Map3View {
  pos: Vec3; forward: Vec3; right: Vec3; half: number; rim: number;
  /** How far above the floor the map is seen from, in radians, and how far round from behind the visitor. */
  tilt: number; turn: number;
  /** Pixels per light-year, and whether there is room for every name. */
  k: number; big: boolean;
}
const LOOK = { sun: '255,214,130', star: '215,226,255', nebula: '255,150,150', culture: '255,214,130', ai: '255,150,215', home: '120,230,160' } as const;

export function drawMap3(g: CanvasRenderingContext2D, w: number, h: number, v: Map3View, things: MapThing[]) {
  // Ahead lies to the back of the map.
  const flat = sub(v.forward, scale(POLE, dot(v.forward, POLE))), f0 = normalize(Math.hypot(...flat) > 0.05 ? flat : CORE), r0 = cross(f0, POLE);
  const c = Math.cos(v.turn), s = Math.sin(v.turn), f = add(scale(f0, c), scale(r0, s)), r = cross(f, POLE);
  const X = w / 2, Y = h / 2 + (v.big ? 0 : h * 0.02), st = Math.sin(v.tilt), ct = Math.cos(v.tilt);
  const at = (p: Vec3) => ({ x: X + dot(p, r) * v.k, y: Y - (dot(p, f) * st + dot(p, POLE) * ct) * v.k, deep: dot(p, f), high: dot(p, POLE) });
  const floor = (p: Vec3) => sub(p, scale(POLE, dot(p, POLE)));
  const R = v.rim * v.k, u = v.big ? 1.5 : 1;
  g.clearRect(0, 0, w, h);
  // The ball of known sky.
  const ball = g.createRadialGradient(X, Y, R * 0.55, X, Y, R);
  ball.addColorStop(0, 'rgba(70,100,210,0.03)'); ball.addColorStop(1, 'rgba(90,125,235,0.2)');
  g.fillStyle = ball; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill();
  g.strokeStyle = 'rgba(140,165,255,0.35)'; g.lineWidth = 1; g.stroke();
  // The floor: rings, spokes, and its edge.
  g.fillStyle = 'rgba(90,120,230,0.1)'; g.beginPath(); g.ellipse(X, Y, R, R * st, 0, 0, 7); g.fill();
  for (let d = 500; d < v.rim; d += 500) { g.strokeStyle = `rgba(140,165,255,${d % 1000 ? 0.13 : 0.24})`; g.beginPath(); g.ellipse(X, Y, d * v.k, d * v.k * st, 0, 0, 7); g.stroke(); }
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6, side = cross(POLE, CORE), p = at(scale(add(scale(CORE, Math.cos(a)), scale(side, Math.sin(a))), v.rim)), q = at(scale(add(scale(CORE, Math.cos(a)), scale(side, Math.sin(a))), 500));
    g.strokeStyle = 'rgba(140,165,255,0.12)'; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(p.x, p.y); g.stroke();
  }
  g.strokeStyle = 'rgba(160,185,255,0.75)'; g.lineWidth = u; g.beginPath(); g.ellipse(X, Y, R, R * st, 0, 0, 7); g.stroke();
  // What is ahead, as far as the edge.
  const N = 18, me = at(v.pos), reach = (a: number) => { const d = add(scale(v.forward, Math.cos(a)), scale(v.right, Math.sin(a))), e = edgeAlong(v.pos, d, v.rim); return { e, p: at(add(v.pos, scale(d, e.inside ? e.far! : v.rim * 0.12))) }; };
  for (let i = 0; i < N; i++) {
    const a = reach(v.half * ((2 * i) / N - 1)), b = reach(v.half * ((2 * (i + 1)) / N - 1));
    g.fillStyle = `rgba(${tint(a.e)},0.2)`; g.beginPath(); g.moveTo(me.x, me.y); g.lineTo(a.p.x, a.p.y); g.lineTo(b.p.x, b.p.y); g.fill();
    g.strokeStyle = `rgba(${tint(a.e)},0.9)`; g.lineWidth = u * 1.3; g.beginPath(); g.moveTo(a.p.x, a.p.y); g.lineTo(b.p.x, b.p.y); g.stroke();
  }
  const stem = (p: Vec3, rgb: string, strong: number) => {
    const a = at(p), b = at(floor(p));
    g.strokeStyle = `rgba(${rgb},${(a.high >= 0 ? 0.55 : 0.28) * strong})`; g.lineWidth = u * 0.8; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    g.beginPath(); g.ellipse(b.x, b.y, 2.4 * u, 2.4 * u * st, 0, 0, 7); g.stroke();
    return a;
  };
  g.font = `${v.big ? 13 : 10}px system-ui, sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'left';
  const taken = [{ x: me.x - 9 * u, y: me.y, w: 18 * u }];
  const name = (p: { x: number; y: number }, text: string, rgb: string) => {
    const wide = g.measureText(text).width, x = p.x + 6 * u;
    if (x + wide > w - 4 || taken.some((o) => Math.abs(o.y - p.y) < (v.big ? 15 : 11) && x < o.x + o.w + 6 && o.x < x + wide + 6)) return;
    taken.push({ x, y: p.y, w: wide }); g.fillStyle = `rgba(${rgb},0.95)`; g.fillText(text, x, p.y);
  };
  if (v.big) { const p = at(scale(CORE, v.rim * 1.06)); g.textAlign = 'center'; g.fillStyle = 'rgba(160,185,255,0.8)'; g.fillText('To the middle of the galaxy', p.x, p.y); g.textAlign = 'left'; }
  const shown = things.filter((t) => Math.hypot(...t.pos) <= v.rim * 1.02);
  if (v.big) for (const t of shown) if (t.name) { const p = at(t.pos); taken.push({ x: p.x - 3, y: p.y, w: 3 }); }
  for (const t of shown.sort((a, b) => dot(b.pos, f) - dot(a.pos, f))) {
    const rgb = LOOK[t.kind], quiet = t.kind === 'star' && !t.name, p = stem(t.pos, rgb, quiet ? 0.5 : 1);
    g.fillStyle = g.strokeStyle = `rgba(${rgb},${quiet ? 0.6 : 1})`;
    g.beginPath();
    if (t.kind === 'culture' || t.kind === 'ai') { g.lineWidth = u; g.arc(p.x, p.y, 3 * u, 0, 7); g.stroke(); }
    else if (t.kind === 'nebula') { g.globalAlpha = 0.35; g.arc(p.x, p.y, 4.5 * u, 0, 7); g.fill(); g.globalAlpha = 1; g.beginPath(); g.arc(p.x, p.y, 1.6 * u, 0, 7); g.fill(); }
    else if (t.kind === 'home') { g.lineWidth = u; g.strokeRect(p.x - 2.5 * u, p.y - 2.5 * u, 5 * u, 5 * u); }
    else { g.arc(p.x, p.y, (t.kind === 'sun' ? 2.6 : quiet ? 1 : 1.8) * u, 0, 7); g.fill(); }
    if (t.name && (v.big || t.kind === 'sun' || t.kind === 'star')) name(p, t.name, rgb);
  }
  // The visitor, pointing where they look.
  stem(v.pos, '255,255,255', 1.6);
  const tip = at(add(v.pos, scale(v.forward, 100))), dx = tip.x - me.x, dy = tip.y - me.y, a = Math.hypot(dx, dy) > 0.5 ? Math.atan2(dy, dx) : -Math.PI / 2;
  g.save(); g.translate(me.x, me.y); g.rotate(a); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(7 * u, 0); g.lineTo(-4.5 * u, 4.5 * u); g.lineTo(-2 * u, 0); g.lineTo(-4.5 * u, -4.5 * u); g.fill(); g.restore();
}
