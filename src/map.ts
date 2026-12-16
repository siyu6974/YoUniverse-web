/** A small map of where the visitor is among the major stars, and how far ahead the star data runs out. */
import { DEEP, shareAt, THIN } from './edge';
import { add, cross, dot, len, normalize, scale, sub, type Vec3 } from './math';

/** Distance from the Sun, in light-years, at which the sky starts to miss many of its stars. */
export const RIM = (() => { let d = 0; while (shareAt(DEEP, d) >= THIN) d += 10; return d; })();

/** How far one can fly from `pos` along the unit vector `dir` before reaching the rim; 0 when past it and flying away. */
export function aheadOf(pos: Vec3, dir: Vec3, rim = RIM): number {
  const b = dot(pos, dir), q = b * b - dot(pos, pos) + rim * rim;
  return q < 0 ? 0 : Math.max(0, -b + Math.sqrt(q));
}

export interface MapView { pos: Vec3; right: Vec3; up: Vec3; forward: Vec3; tan: number }
export interface MapStar { pos: Vec3; name: string }

const tint = (d: number) => (d > 1200 ? '140,225,190' : d > 400 ? '255,205,120' : '255,125,105');
const BOX = 2300;

export function drawCube(g: CanvasRenderingContext2D, x: number, y: number, s: number, v: MapView, stars: MapStar[]) {
  // Seen from behind and above the visitor, so that ahead is into the map.
  const tilt = 0.85, f = normalize(add(scale(v.forward, Math.cos(tilt)), scale(v.up, -Math.sin(tilt)))), u = cross(v.right, f), k = s / (BOX * 3.3);
  const at = (p: Vec3) => { const z = 1 + dot(p, f) / (BOX * 7); return { x: x + s / 2 + (dot(p, v.right) * k) / z, y: y + s / 2 - (dot(p, u) * k) / z, z: dot(p, f) }; };
  const line = (a: Vec3, b: Vec3) => { const p = at(a), q = at(b); g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke(); };
  g.lineWidth = 1;
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) {
    const c = (n: number): Vec3 => [n & 1 ? BOX : -BOX, n & 2 ? BOX : -BOX, n & 4 ? BOX : -BOX], m = scale(add(c(i), c(i | bit)), 0.5);
    g.strokeStyle = `rgba(150,175,255,${dot(m, f) > 0 ? 0.16 : 0.42})`;
    line(c(i), c(i | bit));
  }
  // The ball within which the sky is well known.
  const o = at([0, 0, 0]), r = RIM * k, ball = g.createRadialGradient(o.x, o.y, r * 0.2, o.x, o.y, r);
  ball.addColorStop(0, 'rgba(90,120,220,0.05)'); ball.addColorStop(0.9, 'rgba(90,120,220,0.16)'); ball.addColorStop(1, 'rgba(120,150,255,0.3)');
  g.fillStyle = ball; g.beginPath(); g.arc(o.x, o.y, r, 0, 7); g.fill();
  dots(g, stars, at);
  const ahead = aheadOf(v.pos, v.forward), me = at(v.pos), end = add(v.pos, scale(v.forward, Math.max(ahead, 350)));
  g.strokeStyle = g.fillStyle = `rgba(${tint(ahead)},0.95)`; g.lineWidth = 2;
  line(v.pos, end);
  const e = at(end); g.beginPath(); g.arc(e.x, e.y, 3.5, 0, 7); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(me.x, me.y, 4, 0, 7); g.fill();
}

export function drawDisc(g: CanvasRenderingContext2D, x: number, y: number, s: number, v: MapView, stars: MapStar[]) {
  // A flat slice through the visitor, who stays in the middle with ahead at the top.
  const R = s / 2, cx = x + R, cy = y + R, k = R / 2600;
  g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip();
  g.fillStyle = 'rgba(8,10,24,0.72)'; g.fillRect(x, y, s, s);
  const at = (p: Vec3) => { const d = sub(p, v.pos); return { x: cx + dot(d, v.right) * k, y: cy - dot(d, v.forward) * k, z: dot(d, v.up) }; };
  const o = at([0, 0, 0]), off = dot(v.pos, v.up), slice = Math.sqrt(Math.max(0, RIM * RIM - off * off)) * k;
  if (slice) { g.fillStyle = 'rgba(80,110,210,0.22)'; g.strokeStyle = 'rgba(140,165,255,0.7)'; g.lineWidth = 1.2; g.beginPath(); g.arc(o.x, o.y, slice, 0, 7); g.fill(); g.stroke(); }
  // What lies ahead in view, coloured by how near the rim is.
  for (let i = -12; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.atan(v.tan), way = add(scale(v.forward, Math.cos(a)), scale(v.right, Math.sin(a))), d = aheadOf(v.pos, way);
    g.fillStyle = `rgba(${tint(d)},0.3)`;
    g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, Math.max(d * k, 10), -Math.PI / 2 + a - Math.atan(v.tan) / 24, -Math.PI / 2 + a + Math.atan(v.tan) / 24); g.fill();
  }
  dots(g, stars, at);
  g.restore();
  g.strokeStyle = 'rgba(150,175,255,0.35)'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx + 5, cy + 5); g.lineTo(cx - 5, cy + 5); g.fill();
}

function dots(g: CanvasRenderingContext2D, stars: MapStar[], at: (p: Vec3) => { x: number; y: number; z: number }) {
  g.font = '10px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  const taken: { x: number; y: number; w: number }[] = [];
  for (const s of stars) {
    const p = at(s.pos), sun = len(s.pos) < 1;
    g.fillStyle = sun ? 'rgba(255,214,130,1)' : `rgba(225,232,255,${(s.name ? 0.9 : 0.4) * (p.z > 900 ? 0.6 : 1)})`;
    g.beginPath(); g.arc(p.x, p.y, sun ? 2.6 : s.name ? 1.8 : 0.9, 0, 7); g.fill();
    const w = g.measureText(s.name).width;
    if (!s.name || taken.some((t) => Math.abs(t.y - p.y) < 11 && p.x < t.x + t.w + 8 && t.x < p.x + w + 8)) continue;
    taken.push({ x: p.x, y: p.y, w });
    g.fillText(s.name, p.x + 5, p.y);
  }
}
