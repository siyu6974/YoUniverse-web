/** A tilted map of the known sky: a round floor along the plane of the galaxy, with a stem from everything down (or up) to it. */
import { shareAt, THIN, type Shares } from './edge';
import { add, cross, dot, len, normalize, scale, sub, type Vec3 } from './math';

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

/** Calm, then amber, then red as the edge comes nearer. */
export const tint = (e: { inside: boolean; far: number | null }) => (!e.inside || e.far! < 400 ? '255,125,105' : e.far! < 1200 ? '255,205,120' : '140,225,190');

/** Perpendicular to the plane of the galaxy, towards its north, and the way to its middle. */
export const POLE: Vec3 = normalize([-0.8676, -0.1981, 0.456]);
const CORE: Vec3 = normalize([-0.0549, -0.8734, -0.4838]);
const onFloor = (p: Vec3) => sub(p, scale(POLE, dot(p, POLE)));

/** Which way along the floor is ahead. Facing nearly straight up or down from it there is hardly one, and `before` is kept. */
export function headingOf(forward: Vec3, before: Vec3 = CORE): Vec3 {
  const flat = onFloor(forward);
  return len(flat) > 0.15 ? normalize(flat) : before;
}

/** How the map is held: `ahead` lies to its back, `turn` round from there, seen from `tilt` above the floor (radians), with `k` pixels to a light-year around (x, y). */
export interface Hold { ahead: Vec3; turn: number; tilt: number; k: number; x: number; y: number }
/** Places points on the map; `deep` grows towards its back, `high` is the height above the floor in light-years. */
export function placer({ ahead, turn, tilt, k, x, y }: Hold) {
  const f = add(scale(ahead, Math.cos(turn)), scale(cross(ahead, POLE), Math.sin(turn))), r = cross(f, POLE), st = Math.sin(tilt), ct = Math.cos(tilt);
  return (p: Vec3) => { const deep = dot(p, f), high = dot(p, POLE); return { x: x + dot(p, r) * k, y: y - (deep * st + high * ct) * k, deep, high }; };
}

/** Pixels to a light-year so that the known sky fills `radius`, and more than that once the visitor is outside it. */
export const fitting = (radius: number, rim: number, pos: Vec3) => Math.max(radius, 20) / Math.max(rim, len(pos) * 1.04);

export interface MapThing { pos: Vec3; name: string; kind: 'sun' | 'star' | 'nebula' | 'culture' | 'ai' | 'home'; go?: () => void }
export interface Visitor { pos: Vec3; forward: Vec3; right: Vec3; up: Vec3; /** Half the width of the view, in radians. */ half: number; /** The tangent of half its height. */ tall: number; rim: number }
/**
 * Where the sight through a point of the screen ends, with x and y from -1 to 1 across and up: at the edge of the known sky.
 * From outside, all of it ends as far off as that sky is straight ahead, or after a short way when it is not.
 */
export function inView(v: Visitor, x: number, y: number) {
  const way = (x: number, y: number) => normalize(add(v.forward, add(scale(v.right, x * Math.tan(v.half)), scale(v.up, y * v.tall)))), d = way(x, y), edge = edgeAlong(v.pos, d, v.rim);
  const far = edge.inside ? edge.far! : edgeAlong(v.pos, v.forward, v.rim).far ?? Math.max(v.rim, len(v.pos)) * 0.12;
  return { end: add(v.pos, scale(d, far)), edge };
}

/** Where a thing was drawn, and where its name is, if it got one. */
export interface Spot { thing: MapThing; x: number; y: number; name?: { x: number; w: number } }
const LOOK = { sun: '255,214,130', star: '215,226,255', nebula: '255,150,150', culture: '255,214,130', ai: '255,150,215', home: '120,230,160' } as const;

/** The thing at a point of the map: the dot right there, or else the one whose name is there, or else the nearest dot within `reach`. */
export function spotAt(spots: Spot[], x: number, y: number, reach: number): MapThing | undefined {
  const far = (s: Spot) => Math.hypot(s.x - x, s.y - y), near = spots.filter((s) => far(s) < reach).sort((a, b) => far(a) - far(b))[0];
  if (near && far(near) < 8) return near.thing;
  return (spots.find((s) => s.name && x > s.name.x - 4 && x < s.name.x + s.name.w + 4 && Math.abs(y - s.y) < 11) ?? near)?.thing;
}

/** Draws it `w` by `h` pixels; `big` has room for every name and larger marks. */
export function drawMap(g: CanvasRenderingContext2D, w: number, h: number, v: Visitor, hold: Hold, things: MapThing[], big: boolean): Spot[] {
  const at = placer(hold), { x: X, y: Y, k } = hold, st = Math.sin(hold.tilt), R = v.rim * k, u = big ? 1.5 : 1, spots: Spot[] = [];
  g.clearRect(0, 0, w, h);
  // The ball of known sky.
  const ball = g.createRadialGradient(X, Y, R * 0.5, X, Y, R);
  ball.addColorStop(0, 'rgba(10,14,36,0.55)'); ball.addColorStop(1, 'rgba(38,54,120,0.5)');
  g.fillStyle = ball; g.beginPath(); g.arc(X, Y, R, 0, 7); g.fill();
  g.strokeStyle = 'rgba(140,165,255,0.4)'; g.lineWidth = 1; g.stroke();
  // The floor: rings, spokes, and its edge.
  g.fillStyle = 'rgba(90,120,230,0.1)'; g.beginPath(); g.ellipse(X, Y, R, R * st, 0, 0, 7); g.fill();
  for (let d = 500; d < v.rim - 100; d += 500) { g.strokeStyle = `rgba(140,165,255,${d % 1000 ? 0.13 : 0.24})`; g.beginPath(); g.ellipse(X, Y, d * k, d * k * st, 0, 0, 7); g.stroke(); }
  const side = cross(POLE, CORE);
  for (let i = 0; i < 12; i++) {
    const way = add(scale(CORE, Math.cos((i * Math.PI) / 6)), scale(side, Math.sin((i * Math.PI) / 6))), p = at(scale(way, v.rim)), q = at(scale(way, 500));
    g.strokeStyle = 'rgba(140,165,255,0.12)'; g.beginPath(); g.moveTo(q.x, q.y); g.lineTo(p.x, p.y); g.stroke();
  }
  g.strokeStyle = 'rgba(160,185,255,0.75)'; g.lineWidth = u; g.beginPath(); g.ellipse(X, Y, R, R * st, 0, 0, 7); g.stroke();
  // What is in view, as far as the edge: a pyramid from the visitor, as wide and as tall as the screen shows, ending on the ball.
  const N = 10, me = at(v.pos), reach = (x: number, y: number) => { const { end, edge } = inView(v, x, y); return { e: edge, p: at(end) }; };
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]], line = (x0: number, y0: number, x1: number, y1: number) => Array.from({ length: N + 1 }, (_, i) => reach(x0 + ((x1 - x0) * i) / N, y0 + ((y1 - y0) * i) / N));
  const sides = corners.map(([x, y], i) => { const [p, q] = corners[(i + 1) % 4]; return line(x, y, p, q); }), colour = tint(reach(0, 0).e);
  for (const side of sides) {
    g.fillStyle = `rgba(${colour},0.07)`; g.beginPath(); g.moveTo(me.x, me.y); for (const { p } of side) g.lineTo(p.x, p.y); g.fill();
    g.strokeStyle = `rgba(${colour},0.45)`; g.lineWidth = u * 0.7; g.beginPath(); g.moveTo(me.x, me.y); g.lineTo(side[0].p.x, side[0].p.y); g.stroke();
  }
  g.fillStyle = `rgba(${colour},0.16)`; g.beginPath(); for (const { p } of sides.flat()) g.lineTo(p.x, p.y); g.fill();
  if (big) for (const t of [-1 / 3, 1 / 3]) for (const across of [line(-1, t, 1, t), line(t, -1, t, 1)]) { g.strokeStyle = `rgba(${colour},0.25)`; g.lineWidth = 1; g.beginPath(); for (const { p } of across) g.lineTo(p.x, p.y); g.stroke(); }
  for (const side of sides) for (let i = 0; i < N; i++) { const p = side[i], q = side[i + 1]; g.strokeStyle = `rgba(${tint(p.e)},0.9)`; g.lineWidth = u * 1.2; g.beginPath(); g.moveTo(p.p.x, p.p.y); g.lineTo(q.p.x, q.p.y); g.stroke(); }
  const stem = (p: Vec3, rgb: string, strong: number) => {
    const a = at(p), b = at(onFloor(p));
    g.strokeStyle = `rgba(${rgb},${(a.high >= 0 ? 0.55 : 0.28) * strong})`; g.lineWidth = u * 0.8; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    g.beginPath(); g.ellipse(b.x, b.y, 2.4 * u, 2.4 * u * st, 0, 0, 7); g.stroke();
    return a;
  };
  g.font = `${big ? 13 : 10}px system-ui, sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'left';
  const taken = [{ x: me.x - 9 * u, y: me.y, w: 18 * u }];
  // To the right of its dot, or to the left when something is in the way there.
  const name = (s: Spot, rgb: string) => {
    const wide = g.measureText(s.thing.name).width, free = (x: number) => x > 4 && x + wide < w - 4 && !taken.some((o) => Math.abs(o.y - s.y) < (big ? 15 : 11) && x < o.x + o.w + 5 && o.x < x + wide + 5);
    const x = [s.x + 6 * u, s.x - 6 * u - wide].find(free);
    if (x === undefined) return;
    taken.push({ x, y: s.y, w: wide }); s.name = { x, w: wide };
    g.fillStyle = `rgba(${rgb},0.95)`; g.fillText(s.thing.name, x, s.y);
  };
  if (big) { const p = at(scale(CORE, v.rim * 1.12)), text = 'To the middle of the galaxy', half = g.measureText(text).width / 2, x = Math.min(w - half - 8, Math.max(half + 8, p.x)); g.textAlign = 'center'; g.fillStyle = 'rgba(160,185,255,0.8)'; g.fillText(text, x, p.y); g.textAlign = 'left'; taken.push({ x: x - half, y: p.y, w: half * 2 }); }
  const shown = things.filter((t) => { const p = at(t.pos); return p.x > 0 && p.x < w && p.y > 0 && p.y < h && (big || len(t.pos) < v.rim); });
  if (big) for (const t of shown) if (t.name) { const p = at(t.pos); taken.push({ x: p.x - 3, y: p.y, w: 3 }); }
  for (const t of shown.sort((a, b) => at(b.pos).deep - at(a.pos).deep)) {
    const rgb = LOOK[t.kind], quiet = t.kind === 'star' && !t.name, p = stem(t.pos, rgb, quiet || len(t.pos) > v.rim ? 0.5 : 1);
    g.globalAlpha = len(t.pos) > v.rim ? 0.55 : 1; // past the edge, and often only seen through the ball
    g.fillStyle = g.strokeStyle = `rgba(${rgb},${quiet ? 0.6 : 1})`;
    g.beginPath();
    if (t.kind === 'culture' || t.kind === 'ai') { g.lineWidth = u; g.arc(p.x, p.y, 3 * u, 0, 7); g.stroke(); }
    else if (t.kind === 'nebula') { g.fillStyle = `rgba(${rgb},0.35)`; g.arc(p.x, p.y, 4.5 * u, 0, 7); g.fill(); g.fillStyle = `rgb(${rgb})`; g.beginPath(); g.arc(p.x, p.y, 1.6 * u, 0, 7); g.fill(); }
    else if (t.kind === 'home') { g.lineWidth = u; g.strokeRect(p.x - 2.5 * u, p.y - 2.5 * u, 5 * u, 5 * u); }
    else { g.arc(p.x, p.y, (t.kind === 'sun' ? 2.6 : quiet ? 1 : 1.8) * u, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    spots.push({ thing: t, x: p.x, y: p.y });
  }
  // Names are handed out by how much they help, nearer things first among equals.
  for (const kind of ['sun', 'home', 'ai', 'culture', 'star', 'nebula'] as const) for (const past of [false, true]) for (const s of spots) {
    if (s.thing.kind === kind && s.thing.name && len(s.thing.pos) > v.rim === past) name(s, LOOK[kind]);
  }
  // The visitor, pointing where they look.
  stem(v.pos, '255,255,255', 1.6);
  const tip = at(add(v.pos, scale(v.forward, 100 / k))), dx = tip.x - me.x, dy = tip.y - me.y, a = Math.hypot(dx, dy) > 0.5 ? Math.atan2(dy, dx) : -Math.PI / 2;
  g.save(); g.translate(me.x, me.y); g.rotate(a); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(7 * u, 0); g.lineTo(-4.5 * u, 4.5 * u); g.lineTo(-2 * u, 0); g.lineTo(-4.5 * u, -4.5 * u); g.fill(); g.restore();
  return spots;
}
