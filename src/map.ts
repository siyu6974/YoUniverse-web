/** A small round map: where the visitor is among the major stars, and how far ahead the known sky reaches. */
import { shareAt, THIN, type Shares } from './edge';
import { dot, len, sub, type Vec3 } from './math';

/** Distance from the Sun, in light-years, at which the sky starts to miss many of its stars. */
export function rimOf(table: Shares): number {
  let d = 0;
  while (shareAt(table, d) >= THIN) d += 1;
  return d;
}

/**
 * What lies along the unit vector `dir`: how far off the edge of the known sky is, seen from inside it (`inside`) or from out there.
 * Out there, `far` is null when that way leads past it.
 */
export function edgeAlong(pos: Vec3, dir: Vec3, rim: number): { inside: boolean; far: number | null } {
  const b = dot(pos, dir), c = dot(pos, pos) - rim * rim, q = b * b - c;
  if (c < 0) return { inside: true, far: -b + Math.sqrt(q) };
  return { inside: false, far: q < 0 || b >= 0 ? null : -b - Math.sqrt(q) };
}

export interface MapView { pos: Vec3; right: Vec3; up: Vec3; forward: Vec3; /** Half the width of the view, in radians. */ half: number; rim: number }
export interface MapStar { pos: Vec3; name: string }

/** Light-years from the middle of the map to its rim. */
const SPAN = 2600;
/** Where the Sun is shown: at its place, as a mark on the rim, or in words when it is far off straight above or below. */
export function sunMark(v: Pick<MapView, 'pos' | 'right' | 'up' | 'forward'>): 'on' | 'rim' | 'above' | 'below' {
  const far = len(v.pos), up = -dot(v.pos, v.up);
  if (far <= SPAN) return 'on';
  return Math.abs(up) > 0.9 * far ? (up > 0 ? 'above' : 'below') : 'rim';
}
/** Calm, then amber, then red as the edge comes nearer. */
export const tint = (e: { inside: boolean; far: number | null }) => (!e.inside || e.far! < 400 ? '255,125,105' : e.far! < 1200 ? '255,205,120' : '140,225,190');

/** Draws the flat slice through the visitor, who stays in the middle with ahead at the top. `s` is its width in pixels. */
export function drawMap(g: CanvasRenderingContext2D, s: number, v: MapView, stars: MapStar[]) {
  const R = s / 2, r = R - 1, k = r / SPAN, at = (p: Vec3) => { const d = sub(p, v.pos); return { x: R + dot(d, v.right) * k, y: R - dot(d, v.forward) * k, z: dot(d, v.up) }; };
  g.clearRect(0, 0, s, s);
  g.save();
  g.beginPath(); g.arc(R, R, r, 0, 7); g.clip();
  g.fillStyle = 'rgba(8,10,24,0.72)'; g.fillRect(0, 0, s, s);
  const sun = at([0, 0, 0]), slice = Math.sqrt(Math.max(0, v.rim * v.rim - sun.z * sun.z)) * k;
  if (slice) {
    g.fillStyle = 'rgba(80,110,210,0.22)'; g.strokeStyle = 'rgba(140,165,255,0.7)'; g.lineWidth = 1.2;
    g.beginPath(); g.arc(sun.x, sun.y, slice, 0, 7); g.fill(); g.stroke();
  }
  // What is in view, as far as the edge.
  const N = 24, step = (2 * v.half) / N;
  for (let i = 0; i < N; i++) {
    const a = (i + 0.5) * step - v.half, c = Math.cos(a), n = Math.sin(a);
    const e = edgeAlong(v.pos, [v.forward[0] * c + v.right[0] * n, v.forward[1] * c + v.right[1] * n, v.forward[2] * c + v.right[2] * n], v.rim);
    g.fillStyle = `rgba(${tint(e)},0.3)`;
    g.beginPath(); g.moveTo(R, R); g.arc(R, R, e.inside ? Math.max(e.far! * k, 10) : 10, a - step / 2 - Math.PI / 2, a + step / 2 - Math.PI / 2); g.fill();
  }
  g.font = '10px system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
  // Names keep clear of each other and of the arrow in the middle.
  const taken = [{ x: R - 9, y: R, w: 10 }], mark = sunMark(v);
  if (mark === 'above' || mark === 'below') taken.push({ x: R - 45, y: R + 18, w: 90 });
  for (const t of stars) {
    const p = at(t.pos), home = len(t.pos) < 1;
    if ((home && mark !== 'on') || Math.hypot(p.x - R, p.y - R) > r - 3) continue;
    g.fillStyle = home ? `rgba(255,214,130,${Math.abs(p.z) > 900 ? 0.6 : 1})` : `rgba(225,232,255,${(t.name ? 0.9 : 0.4) * (Math.abs(p.z) > 900 ? 0.6 : 1)})`;
    g.beginPath(); g.arc(p.x, p.y, home ? 2.6 : t.name ? 1.8 : 0.9, 0, 7); g.fill();
    if (!t.name) continue;
    const w = g.measureText(t.name).width, end = Math.abs(p.y - R) < r ? R + Math.sqrt(r * r - (p.y - R) ** 2) - 3 : 0;
    if (p.x + 5 + w > end || taken.some((o) => Math.abs(o.y - p.y) < 11 && p.x < o.x + o.w + 8 && o.x < p.x + w + 8)) continue;
    taken.push({ x: p.x, y: p.y, w });
    g.fillText(t.name, p.x + 5, p.y);
  }
  g.restore();
  g.strokeStyle = 'rgba(150,175,255,0.35)'; g.lineWidth = 1; g.beginPath(); g.arc(R, R, r, 0, 7); g.stroke();
  // Off the map, the Sun is a mark on its rim that shows the way back.
  const dx = sun.x - R, dy = sun.y - R, off = Math.hypot(dx, dy);
  if (mark === 'rim') { g.fillStyle = 'rgb(255,214,130)'; g.beginPath(); g.arc(R + (dx / off) * (r - 4), R + (dy / off) * (r - 4), 3, 0, 7); g.fill(); }
  else if (mark !== 'on') { g.fillStyle = 'rgb(255,214,130)'; g.textAlign = 'center'; g.fillText(`Sun far ${mark}`, R, R + 18); }
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(R, R - 7); g.lineTo(R + 5, R + 5); g.lineTo(R - 5, R + 5); g.fill();
}
