import { hoverChanged } from './pick';
import { dialogFrame, enterSubmits } from './dialog';
import { MAX_YEARS, driftStars, heldPins, yearsLabel } from './drift';
import { DeepSky } from './deep';
import { MilkyWay } from './milkyway';
import { Nebulae } from './nebulae';
import { existsAt, lookingFov, objectAt, OBJECTS, rightThere, searchObjects, starWins, viewingDistance, visibleRadius, type SkyObject } from './objects';
import { BASE, DEEP, shareAt, THIN } from './edge';
import { Chart } from './chart';
import { forHolding } from './hold';
import { placeNote, type Anchor } from './note';
import { drawMap, edgeAlong, fitting, headingOf, rimOf, tint, type MapThing } from './map';
import { loadCatalog, nearestStar, pickStar, starAbsMag, starName, starPos, type Catalog } from './catalog';
import {
  decodeCulture, deleteLocalCulture, encodeCulture, forLink, loadLocalCultures, newId, ORIGIN_LABEL, polylinesOf,
  sanitizeCulture, saveLocalCulture, segmentsOf, type Constellation, type RegistryEntry, type SkyCulture,
} from './culture';
import {
  add, apparentMagnitude, cameraBasis, clamp, dot, easeInOut, len, lerp, limitingMagnitude, normalize, NORTH, rollTo, scale, sub, yawPitchOf, type Vec3, fmtMag,
} from './math';
import { figureLayout, fitBase, homeScale, MAX_PINS, pinUv, type Pin } from './rig';
import { shiftAt, stepVelocity } from './flight';
import { figureCentre, Orbit } from './orbit';
import { searchStars } from './search';
import { distortion, fadeFor, lineStrength, shapeSignature } from './shape';
import { anchorWeights, Renderer, type Artwork, type Camera, type LineSet } from './renderer';

// ---------- small DOM helpers (text is always set with textContent, never as HTML) ----------
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (v !== undefined && v !== false) e.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) e.append(kid);
  return e;
}
const fmtLy = (d: number) => (d < 10 ? d.toFixed(2) : d < 1000 ? d.toFixed(1) : Math.round(d).toLocaleString()) + ' ly';

let toastTimer = 0;
function toast(msg: string, ms = 3200) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), ms);
}

let modalOpener: HTMLElement | null = null;
function modal(...kids: Child[]) {
  const box = $('modal-box');
  // Remember what had focus so it can be given back; a dialog opened from another dialog keeps the first opener.
  if ($('modal').hidden) modalOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  box.replaceChildren(...(kids.filter(Boolean) as (Node | string)[]));
  const title = box.querySelector('h2');
  if (title) { title.id = 'modal-title'; box.setAttribute('aria-labelledby', 'modal-title'); } else box.removeAttribute('aria-labelledby');
  $('modal').hidden = false;
  fitModal();
  box.querySelector<HTMLElement>('input, textarea, button.primary')?.focus({ preventScroll: true });
  box.scrollTop = 0;
}
/** Keeps the dialog in the part of the screen a phone's keyboard leaves visible, so its buttons stay reachable. */
function fitModal() {
  const vv = window.visualViewport, m = $('modal');
  if (!vv || m.hidden) return;
  const f = dialogFrame(innerHeight, vv.offsetTop, vv.height);
  m.style.top = `${f.top}px`;
  m.style.height = `${f.height}px`;
}
function closeModal() {
  if ($('modal').hidden) return;
  $('modal').hidden = true;
  if (modalOpener?.isConnected && modalOpener.offsetParent !== null) modalOpener.focus({ preventScroll: true });
  else if (phone) $('d-menu').focus({ preventScroll: true }); // it was opened from the menu, which has closed
  modalOpener = null;
}
/** Keeps Tab inside the open dialog. */
function trapTab(e: KeyboardEvent) {
  const stops = [...$('modal-box').querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex="0"]')].filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
  if (!stops.length) return e.preventDefault();
  const first = stops[0], last = stops[stops.length - 1], at = document.activeElement;
  if (e.shiftKey ? at === first || !$('modal-box').contains(at) : at === last || !$('modal-box').contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
}

// ---------- state ----------
interface Figure {
  c: Constellation; stars: number[];
  /** Shape as drawn, position of its segments in the line buffer, and current opacity. */
  ref: ReturnType<typeof shapeSignature>; from: Vec3; segStart: number; segCount: number; fade: number;
  /** Its picture, once loaded. */
  art?: Artwork;
}
interface Place { pos: Vec3; label: string; cultures: { id: string; name: string; origin: SkyCulture['origin']; count: number }[]; }
interface Profile { home: Vec3; homeStar: number; welcomed?: boolean; }

const SPEEDS = [1, 10, 100, 1000];
const NEAR = 0.6; // light-years within which you count as "at" a vantage point

let cat: Catalog;
let renderer: Renderer;
const cam: Camera = { pos: [0, 0, 0], yaw: 1.2, pitch: 0.2, fov: 60, up: NORTH, roll: 0 };
/** The sky turning over from one culture's up to another's: how far it started tilted, and when. */
let turnOver: { from: number; t0: number } | null = null;
let profile: Profile;
let registry: RegistryEntry[] = [];
let local: SkyCulture[] = [];
const loaded = new Map<string, SkyCulture>();
let active: SkyCulture | null = null;
let figures: Figure[] = [];
let artworks: Artwork[] = [];
let artToken = 0;
let lineSet: LineSet, hiSet: LineSet, draftSet: LineSet;
const show = { lines: true, labels: true, art: true };
/** Which of SPEEDS the visitor flies at once up to speed, and how they are moving now, in light-years per second. */
let speedIdx = 1, vel: Vec3 = [0, 0, 0];
let selectedStar = -1;
let selectedFigure: Figure | null = null;
/** Circling the selected figure, until the visitor flies off or selects something else. */
let orbit: Orbit | null = null, approach: Figure | null = null;
let hoverStar = -1;
let hoverView: number[] | null = null;
let places: Place[] = [];
/** True when the page is served by the YoUniverse server, which stores published cultures and their artwork. */
let serverOn = false;
/** True when the server can draw line art for a figure. */
let serverArt = false;
const tokens: Record<string, string> = JSON.parse(localStorage.getItem('yo.tokens') ?? '{}');
const bundled = new Set<string>();
/** The clock: how far the stars have been moved from today, and what is needed to move them (fetched on first use). */
const clock = { years: 0, home: null as Float32Array | null, vel: null as Float32Array | null };
/** Where a star is today, whatever the clock says. Figures and pictures are defined by today's sky. */
const homePos = (i: number): Vec3 => (i >= cat.base ? deep!.home(i) : clock.home ? [clock.home[i * 3], clock.home[i * 3 + 1], clock.home[i * 3 + 2]] : starPos(cat, i));
let lineSegs: [number, number][] = [];
/** What a picture was pinned with in today's sky, kept so the pins can follow their stars when the clock moves. */
const rigs = new WeakMap<object, { stars: number[]; uv: number[]; scale: number[]; from: Vec3; show: number }>();
const draw = { on: false, start: -1, segs: [] as [number, number][], editing: null as Constellation | null };
let warp: { from: Vec3; to: Vec3; t0: number; dur: number; yaw0: number; pitch0: number; yaw1: number; pitch1: number; turnAt: number; fov?: [number, number]; done?: () => void } | null = null;
const keys = new Set<string>();
const stick = { x: 0, y: 0, v: 0 }, STILL = { x: 0, y: 0, v: 0 };
const pointer = { x: 0, y: 0, inside: false, type: 'mouse' };
let cssW = 1, cssH = 1;
/** On a phone the sky comes first: a few buttons, a menu, and words beside things instead of cards. */
let phone = false;
const overlay = $<HTMLCanvasElement>('overlay');
const ctx = overlay.getContext('2d')!;

// ---------- projection ----------
function proj() {
  const f = 1 / Math.tan((cam.fov * Math.PI) / 360);
  return { fx: f / (cssW / cssH), fy: f, basis: cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll) };
}
function project(dir: Vec3, p = proj()): { x: number; y: number } | null {
  const z = dot(p.basis.forward, dir);
  if (z < 0.02) return null;
  return { x: (dot(p.basis.right, dir) * p.fx / z * 0.5 + 0.5) * cssW, y: (0.5 - dot(p.basis.up, dir) * p.fy / z * 0.5) * cssH };
}
function rayAt(x: number, y: number): Vec3 {
  const p = proj();
  const nx = ((x / cssW) * 2 - 1) / p.fx, ny = (1 - (y / cssH) * 2) / p.fy;
  return normalize(add(add(scale(p.basis.right, nx), scale(p.basis.up, ny)), p.basis.forward));
}
const pxToRad = (px: number) => (px * cam.fov * Math.PI) / 180 / cssH;
const dirTo = (p: Vec3) => normalize(sub(p, cam.pos));
const starIdx = (id: number) => cat.indexOfId.get(id) ?? deep?.indexOf(id) ?? -1;

// ---------- deep sky ----------
/** Ids from here on belong to deep sky stars. */
const DEEP_IDS = 1_000_000;
/** Null until its index has arrived, and for good when the site was built without it. */
let deep: DeepSky | null = null;
let milkyWay: MilkyWay | null = null;
let nebulae: Nebulae | null = null;
let deepReady: Promise<unknown> = Promise.resolve(), deepSettled = false;
/** Stars of the culture on show that could not be loaded so far. */
let lacking: number[] = [];
const deepSeen = { pos: null as Vec3 | null, at: 0, loaded: null as Vec3 | null, loadedAt: 0 };
const isStar = (id: number) => cat.indexOfId.has(id) || (deep ? deep.knows(id) : id >= DEEP_IDS && id < 2 ** 25);

function openDeepSky() {
  deepReady = DeepSky.load(cat, 'data/deep/', (ranges) => {
    for (const [from, to] of ranges) renderer.updateStars(cat, from, to);
    hoverView = null; // what is under the mouse may be another star now
    if (hoverStar >= cat.base) hoverStar = -1;
    // Stars the culture on show was waiting for may be among them.
    if (active && lacking.length && !draw.on && !place.on && lacking.every((s) => starIdx(s) >= 0)) { lacking = []; activate(active.id, true); }
  }).then((d) => { deep = d; if (clock.years) d.setYears(clock.years); }).catch((err) => console.info('No deep sky:', err)).finally(() => { deepSettled = true; });
}

/** Loads the stars in view of where the visitor is, or is flying to. */
function lookDeep(now: number) {
  if (!deep || now - deepSeen.at < 300) return;
  const to = [...(warp ? warp.to : cam.pos)] as Vec3, step = deepSeen.pos ? len(sub(to, deepSeen.pos)) : 0;
  deepSeen.pos = to; deepSeen.at = now;
  if (!warp && !orbit && step > 150) return; // at full speed there is no point in fetching what is already behind
  // Standing still it looks again now and then, in case something did not arrive.
  if (deepSeen.loaded && len(sub(to, deepSeen.loaded)) < 3 && now - deepSeen.loadedAt < 5000) return;
  deepSeen.loaded = to; deepSeen.loadedAt = now;
  deep.see(to);
}

/** Says so where the catalogue runs out: out there the sky looks emptier than it is. */
let nearEdge = false;
function tellEdge(sun: number) {
  if (!deepSettled) return;
  const share = shareAt(deep ? DEEP : BASE, sun), pct = Math.round(share * 100), on = share < THIN;
  const text = sun > 20000 ? 'Past the edge of the star map' : `Edge of the star map · about ${pct}% of visible stars known`;
  $('edge').hidden = !on;
  document.body.classList.toggle('edge', on);
  if (on && $('edge').textContent !== text) $('edge').textContent = text;
  if (on && !nearEdge) toast(`You are near the edge of the star map. Only about ${pct}% of the stars you would see from here are known to it.`, 7000);
  nearEdge = on;
}

const map = { open: localStorage.getItem('yo.map') !== 'closed', drawnAt: 0, seen: '', ahead: undefined as Vec3 | undefined, stars: [] as { i: number; name: string }[] };
const RIM = { deep: rimOf(DEEP), base: rimOf(BASE) };
const chart = new Chart($('chart'), $<HTMLButtonElement>('chart-close'));
/** The stars on the maps: some that everyone knows, the first ones named first, and the mightiest of the rest as small dots. */
function chartStars() {
  const known = ['Deneb', 'Rigel', 'Antares', 'Canopus', 'Polaris', 'Betelgeuse', 'Spica'], named: typeof map.stars = [], rest: typeof map.stars = [];
  for (let i = 1; i < cat.base; i++) {
    const name = cat.names[i]?.[0] ?? '', o = i * 5;
    if (known.includes(name)) named.push({ i, name });
    else if (cat.f32[o + 3] < -6 && Math.hypot(cat.f32[o], cat.f32[o + 1], cat.f32[o + 2]) < 2300) rest.push({ i, name: '' });
  }
  map.stars = [...named.sort((a, b) => known.indexOf(a.name) - known.indexOf(b.name)), ...rest];
}
const starsOnMap = (): MapThing[] => [{ pos: [0, 0, 0], name: 'Sun', kind: 'sun', go: () => flyTo([0, 0, 0]) },
  ...map.stars.map((s): MapThing => ({ pos: starPos(cat, s.i), name: s.name, kind: 'star', go: s.name ? () => flyToStar(s.i) : undefined }))];
/** The large map also has nebulae, the visitor's home, and the places where sky cultures were drawn. */
const allOnMap = (): MapThing[] => [...starsOnMap(),
  ...places.filter((p) => len(p.pos) > NEAR).map((p): MapThing => ({ pos: p.pos, name: p.cultures.length === 1 ? p.cultures[0].name : p.label, kind: p.cultures.every((c) => c.origin === 'ai') ? 'ai' : 'culture', go: () => visit(p) })),
  { pos: profile.home, name: 'Home', kind: 'home', go: goHome },
  ...objectsNow().filter((o) => o.kind !== 'galaxy').map((o): MapThing => ({ pos: o.pos, name: o.name, kind: 'nebula', go: () => flyToObject(o) }))];
function updateMap(now: number) {
  const box = $('map'), touch = document.body.classList.contains('touch');
  // Small screens have no room for it beside a card or the clock.
  const hide = !deepSettled || draw.on || place.on || (!$('card').hidden && (touch || cssW <= 560)) || (!$('time-bar').hidden && !phone && (touch || cssH <= 560));
  document.body.classList.toggle('map-open', map.open && !hide);
  if (box.hidden !== hide) box.hidden = hide;
  if ((hide && !chart.open) || now - map.drawnAt < 33) return;
  const B = cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll), rim = deep ? RIM.deep : RIM.base;
  const visitor = { pos: cam.pos, ...B, half: Math.atan(Math.tan((cam.fov * Math.PI) / 360) * (cssW / cssH)), tall: Math.tan((cam.fov * Math.PI) / 360), rim };
  if (chart.open) { map.drawnAt = now; return chart.draw(visitor, allOnMap, `${clock.years} ${places.length} ${nebulae?.ready}`); }
  const disc = $<HTMLCanvasElement>('map-disc'), size = map.open || phone ? disc.clientWidth : 0, ratio = Math.min(devicePixelRatio, 2);
  const view = [...cam.pos, cam.yaw, cam.pitch, cam.roll, ...cam.up, cam.fov, cssW, cssH, clock.years, size, ratio, !!deep].join();
  if (view === map.seen) return;
  map.seen = view; map.drawnAt = now;
  const e = edgeAlong(cam.pos, B.forward, rim), far = e.far === null ? '' : `${(e.far >= 100 ? Math.round(e.far / 10) * 10 : Math.round(e.far)).toLocaleString('en-US')} ly`;
  const text = e.inside ? `Edge ahead: ${far}` : far ? `Known sky ahead: ${far}` : 'Past the edge';
  if ($('map-text').textContent !== text) $('map-text').textContent = text;
  $('map-text').style.color = `rgb(${tint(e)})`;
  box.classList.toggle('calm', e.inside && e.far! > 1000);
  if (!size) return;
  if (disc.width !== Math.round(size * ratio)) disc.width = disc.height = Math.round(size * ratio);
  const g = disc.getContext('2d')!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawMap(g, size, size, visitor, { ahead: (map.ahead = headingOf(B.forward, map.ahead)), turn: 0, tilt: 0.5, k: fitting(size / 2 - 2, rim, cam.pos), x: size / 2, y: size / 2 }, phone ? starsOnMap().map((t) => ({ ...t, name: '' })) : starsOnMap(), false);
}
function openChart() { keys.clear(); map.drawnAt = 0; chart.show(); }
/** Folds the small map down to its line of text, or back. */
function foldMap(fold: boolean) {
  map.open = !fold;
  map.seen = '';
  localStorage.setItem('yo.map', fold ? 'closed' : 'open');
  $('map').classList.toggle('folded', fold);
  $('chart-fold').textContent = fold ? 'Show the small map' : 'Hide the small map';
}

/** The star under a point of the screen. */
const starAt = (x: number, y: number, radius: number) => {
  const ray = rayAt(x, y), angle = pxToRad(radius), limit = limitingMagnitude(cam.fov) + 0.8;
  return pickStar(cat, cam.pos, ray, angle, limit, deep?.along(cam.pos, ray, angle, limit));
};

// ---------- cultures ----------
function allEntries(): { id: string; name: string; origin: SkyCulture['origin']; vantage: SkyCulture['vantage']; count: number; author?: string }[] {
  const mineIds = new Set(local.map((c) => c.id));
  return [
    ...registry.filter((r) => !mineIds.has(r.id)),
    ...local.map((c) => ({ id: c.id, name: c.name, origin: c.origin, vantage: c.vantage, count: c.constellations.length, author: c.author })),
  ];
}

function rebuildPlaces() {
  const map = new Map<string, Place>();
  for (const e of allEntries()) {
    const key = e.vantage.pos.map((v) => v.toFixed(1)).join(',');
    let p = map.get(key);
    if (!p) map.set(key, (p = { pos: e.vantage.pos, label: e.vantage.label ?? placeLabel(e.vantage.pos), cultures: [] }));
    p.cultures.push({ id: e.id, name: e.name, origin: e.origin, count: e.count });
  }
  places = [...map.values()];
}

function placeLabel(p: Vec3): string {
  if (len(p) < 0.01) return 'Sol (Earth)';
  const n = nearestStar(cat, p);
  return `near ${starName(cat, n.index)}`;
}

async function getCulture(id: string): Promise<SkyCulture | null> {
  const mine = local.find((c) => c.id === id);
  if (mine) return mine;
  if (loaded.has(id)) return loaded.get(id)!;
  const e = registry.find((r) => r.id === id);
  if (!e) return null;
  const c = sanitizeCulture(await (await fetch(e.file)).json(), { trusted: bundled.has(e.id), knownStar: isStar });
  loaded.set(id, c);
  return c;
}

function segmentBuffer(segs: [number, number][]): Float32Array {
  const out = new Float32Array(segs.length * 6);
  let o = 0;
  for (const [a, b] of segs) {
    const ia = starIdx(a), ib = starIdx(b);
    if (ia < 0 || ib < 0) continue;
    out.set(starPos(cat, ia), o);
    out.set(starPos(cat, ib), o + 3);
    o += 6;
  }
  return out.subarray(0, o);
}

let activation = 0;
/** Shows a culture, or none. False when another was picked before this one was ready. */
async function activate(id: string | null, quiet = false): Promise<boolean> {
  closeSearch(); // its results point at figures of the culture being replaced
  if (draw.on) setDraw(false); // a draft belongs to the culture and figure it was started in
  const turn = ++activation;
  const c = id ? await getCulture(id) : null;
  const far = c ? [...c.constellations.flatMap((k) => [...k.lines.flat(), ...(k.artwork?.anchors.map((a) => a.star) ?? [])]), ...(c.stars ?? []).map((s) => s.star)].filter((s) => s >= DEEP_IDS) : [];
  if (far.length) {
    await deepReady;
    if (turn === activation) await deep?.hold('next', far);
  }
  if (turn !== activation) return false; // another culture was picked meanwhile
  if (draw.on) setDraw(false);
  lacking = far.filter((s) => starIdx(s) < 0);
  if (lacking.length) toast('Some stars of this sky culture could not be loaded.');
  deep?.hold('culture', far); deep?.hold('next', []);
  active = c;
  selectedFigure = null; orbit = approach = null;
  figures = [];
  artworks = [];
  const token = ++artToken;
  if (c) {
    const segs: [number, number][] = [];
    for (const k of c.constellations) {
      const s = segmentsOf(k.lines).filter(([a, b]) => starIdx(a) >= 0 && starIdx(b) >= 0);
      const uniq = [...new Set(k.lines.flat())].map(starIdx).filter((i) => i >= 0);
      const fig: Figure = {
        c: k, stars: uniq, from: k.from ?? c.vantage.pos, ref: shapeSignature(uniq.map(homePos), k.from ?? c.vantage.pos),
        segStart: segs.length, segCount: s.length, fade: 1,
      };
      segs.push(...s);
      figures.push(fig);
      if (k.artwork) loadArtwork(k.artwork, token, fig);
    }
    lineSegs = segs;
    renderer.updateLineSet(lineSet, segmentBuffer(segs));
    updateFades(true);
    localStorage.setItem('yo.active', c.id);
    setUp(c.vantage.up ?? NORTH);
    if (!quiet && distanceToVantage(c) > NEAR) {
      const gone = figures.filter((f) => f.fade < 0.05).length;
      toast(gone > figures.length / 2
        ? `${c.name} was drawn ${fmtLy(distanceToVantage(c))} from here. Most of its figures are too bent to show; open Cultures to go there.`
        : `${c.name} was drawn ${fmtLy(distanceToVantage(c))} from here, so its figures look bent.`, 5000);
    }
  } else {
    lineSegs = [];
    renderer.updateLineSet(lineSet, new Float32Array(0));
    localStorage.removeItem('yo.active');
    setUp(NORTH);
  }
  renderer.updateLineSet(hiSet, new Float32Array(0));
  updateChip();
  if (!$('drawer').hidden) renderDrawer();
  if (selectedStar >= 0 && !$('card').hidden) renewCard(() => showStarCard(selectedStar)); // its name and figure are those of the culture on show
  // A figure's card goes on with the figure as it is now, or goes with it.
  if (shownFigure) { const same = figures.find((f) => f.c.id === shownFigure!.c.id); if (same) renewCard(() => showFigureCard(same)); else hideCard(); }
  return true;
}

const distanceToVantage = (c: SkyCulture) => len(sub(c.vantage.pos, cam.pos));

let lastFades = new Float32Array(0);
/**
 * Figures fade as their shape drifts from how they were drawn, and vanish once they tell nothing.
 * This is a few hundred figures at most and runs a few times a second, not per star.
 */
function updateFades(snap = false) {
  if (!active || !figures.length) return;
  const fade = new Float32Array(lineSet.count);
  for (const f of figures) {
    const target = f.c === draw.editing ? 0 : f.stars.length < 2 ? 1 : fadeFor(distortion(f.ref, shapeSignature(f.stars.map((i) => starPos(cat, i)), cam.pos)), len(sub(cam.pos, f.from)));
    const next = snap ? target : f.fade + (target - f.fade) * 0.35;
    const v = Math.abs(next - target) < 0.01 ? target : next;
    f.fade = v;
    fade.fill(lineStrength(v, show.art && f.art && !(place.on && place.fig === f) ? f.art.fade?.() ?? 1 : 0), f.segStart, f.segStart + f.segCount);
  }
  if (snap || fade.length !== lastFades.length || fade.some((v, i) => v !== lastFades[i])) renderer.updateLineFade(lineSet, lastFades = fade);
}

function loadArtwork(spec: NonNullable<Constellation['artwork']>, token: number, fig: Figure) {
  const idx = spec.anchors.map((a) => starIdx(a.star));
  const weights = anchorWeights(spec.anchors.map((a) => a.uv) as [number, number][]);
  if (!weights || idx.some((i) => i < 0)) return;
  const img = new Image();
  if (!spec.src.startsWith('data:')) img.crossOrigin = 'anonymous';
  img.onload = () => {
    if (token !== artToken) return;
    try {
      // Rig: every star of the figure pins the spot of the picture it sat on when seen from where the figure was drawn.
      const uvs = spec.anchors.map((a) => a.uv) as [[number, number], [number, number], [number, number]];
      const home = idx.map((i) => normalize(sub(homePos(i), fig.from))) as [Vec3, Vec3, Vec3];
      const pos: number[] = [], puv: number[] = [], scale: number[] = [], pinned: number[] = [];
      for (const i of [...new Set([...idx, ...fig.stars])].slice(0, MAX_PINS)) {
        const at = idx.includes(i) ? uvs[idx.indexOf(i)] : pinUv(normalize(sub(homePos(i), fig.from)), uvs, home);
        if (at) { pos.push(...starPos(cat, i)); puv.push(...at); scale.push(homeScale(at, uvs, home)); pinned.push(i); }
      }
      const rig = { stars: pinned, uv: puv, scale, from: fig.from, show: 1 };
      const art: Artwork = { base: null, pinPos: new Float32Array(pos), pinUv: new Float32Array(puv), pinScale: scale, texture: renderer.createTexture(img), fade: () => rig.show * fig.fade };
      rigs.set(art, rig);
      if (clock.years) repin(art);
      artworks.push(art);
      fig.art = art;
      lastFade = 0; // its lines go faint at once
    } catch { /* a cross-origin image without CORS headers cannot be drawn */ }
  };
  img.src = spec.src;
}

function updateChip() {
  document.body.classList.toggle('ai-sky', active?.origin === 'ai');
  $('chip-name').textContent = active ? active.name : 'No sky culture here yet';
  const b = $('chip-badge');
  b.hidden = !active;
  if (active) {
    b.textContent = ORIGIN_LABEL[active.origin];
    b.className = 'badge ' + (active.origin === 'ai' ? 'ai' : active.origin === 'mine' ? 'mine' : '');
  }
  $('menu-culture').textContent = active ? `: ${active.name}` : '';
  const away = $('chip-away');
  const d = active ? distanceToVantage(active) : 0;
  away.hidden = !active || d <= NEAR;
  if (active && d > NEAR) away.textContent = figures.length && figures.every((f) => f.fade < 0.05) ? `too far to recognise · drawn ${fmtLy(d)} from here` : `drawn ${fmtLy(d)} from here`;
}

function figureOfStar(i: number): Figure | null {
  // The one being circled stays, however bent it looks by now.
  return (orbit && selectedFigure?.stars.includes(i) ? selectedFigure : figures.find((f) => f.fade > 0.2 && f.stars.includes(i))) ?? null;
}

function highlight(f: Figure | null) {
  if (f !== selectedFigure) orbit = approach = null;
  selectedFigure = f;
  renderer.updateLineSet(hiSet, f ? segmentBuffer(segmentsOf(f.c.lines)) : new Float32Array(0));
}

// ---------- which way is up ----------
/** Turns the sky to stand the way a culture's makers saw it, still looking at the same spot. */
function setUp(up: Vec3) {
  if (dot(up, cam.up) > 0.99999) return;
  const b = cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll);
  if (warp) {
    // A flight under way turns towards the same star as before, starting again from what is on screen.
    const now = yawPitchOf(b.forward, up), to = yawPitchOf(cameraBasis(warp.yaw1, warp.pitch1, cam.up).forward, up), dy = to.yaw - now.yaw;
    Object.assign(warp, { yaw0: now.yaw, pitch0: now.pitch, yaw1: now.yaw + Math.atan2(Math.sin(dy), Math.cos(dy)), pitch1: to.pitch, turnAt: clamp((performance.now() - warp.t0) / warp.dur, 0, 0.6) });
  }
  const roll = rollTo(b.forward, b.up, up);
  Object.assign(cam, yawPitchOf(b.forward, up), { up, roll });
  turnOver = { from: roll, t0: performance.now() };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { cam.roll = 0; turnOver = null; }
}

// ---------- travel ----------
const middleOf = (f: Figure) => figureCentre(f.from, f.stars.map((i) => starPos(cat, i)));
/** Circles the middle of a figure, from where the visitor is, or from where it was drawn if that is nowhere near. */
function startOrbit(f: Figure) {
  const centre = middleOf(f), drawn = len(sub(centre, f.from));
  const begin = () => { const far = len(sub(cam.pos, centre)); vel = [0, 0, 0]; warp = null; orbit = new Orbit(centre, far, cam, lowerForCard(), calm.matches); };
  const far = len(sub(cam.pos, centre));
  if (far > drawn * 0.4 && far < drawn * 2.5) return begin();
  flyTo([...f.from] as Vec3, { lookAt: centre, lower: lowerForCard(), done: () => { if (approach === f && selectedFigure === f && !$('card').hidden) begin(); approach = null; } });
  approach = f; // on the way there
}
/** The button that starts and stops it, kept up to date like a card's other lines. */
function orbitButton(f: Figure | null, start = 'Circle the figure', stop = 'Stop circling') {
  if (!f || f.stars.length < 2) return null;
  const el = h('button', { title: 'Circle it to see its true shape', onclick: () => { if (orbit || approach) { if (approach) warp = null; orbit = approach = null; } else startOrbit(f); refresh(); } }), refresh = () => { const t = orbit || approach ? stop : start; if (el.textContent !== t) el.textContent = t; };
  refresh();
  return { el, refresh };
}

function flyTo(target: Vec3, opts: { lookAt?: Vec3; lower?: number; fov?: number; done?: () => void } = {}) {
  orbit = approach = null;
  const dist = len(sub(target, cam.pos));
  const look = yawPitchOf(opts.lookAt ? sub(opts.lookAt, cam.pos) : dist > 1e-6 ? sub(target, cam.pos) : cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll).forward, cam.up);
  let dy = look.yaw - cam.yaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  warp = {
    from: [...cam.pos] as Vec3, to: target, turnAt: 0, t0: performance.now(), dur: clamp(1400 + Math.log10(dist + 1) * 900, 1400, 5200),
    yaw0: cam.yaw, pitch0: cam.pitch, yaw1: cam.yaw + dy, pitch1: clamp(look.pitch - (opts.lower ?? 0), -1.5, 1.5), fov: opts.fov ? [cam.fov, opts.fov] : undefined, done: opts.done,
  };
}

function flyToStar(i: number) {
  const p = starPos(cat, i);
  const d = len(sub(p, cam.pos));
  if (d < 0.07) return toast('You are already here.');
  // Close enough that the star is a sun, far enough that it does not fill the screen.
  flyTo(add(p, scale(normalize(sub(cam.pos, p)), 0.05)), { lookAt: p });
}

function visit(place: Place, cultureId?: string) {
  hideCard();
  const id = cultureId ?? place.cultures[0]?.id;
  flyTo([...place.pos] as Vec3);
  if (id) activate(id, true);
}

function goHome() {
  flyTo([...profile.home] as Vec3, { lookAt: starPos(cat, starIdx(profile.homeStar)) });
}

function pickHome(): Profile {
  // A random star within 1,500 light-years of the Sun becomes the home star; the home spot sits just beside it.
  for (;;) {
    const i = Math.floor(Math.random() * cat.base);
    const p = starPos(cat, i), m = starAbsMag(cat, i);
    const d = len(p);
    if (d < 40 || d > 1500 || m < 1 || m > 7) continue;
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return { home: add(p, scale([s * Math.cos(a), s * Math.sin(a), u], 0.4)), homeStar: cat.ids[i] };
  }
}

// ---------- info card ----------
/** Rewrites what the open card says about the visitor's distance, as they move. */
let refreshCard: (() => void) | null = null;
/** A line of the open card that is kept up to date; give all of one card's lines to `refreshCard`. */
function liveLine(cls: string, text: () => string) {
  const el = h('p', { class: cls }, text());
  return { el, refresh: () => { const now = text(); if (el.textContent !== now) el.textContent = now; } };
}
function hideCard() { $('card').hidden = true; shownObject = null; refreshCard = null; selectedStar = -1; orbit = approach = shownFigure = shownPlace = null; putNote(null); }
function card(...kids: Child[]) {
  shownObject = shownFigure = shownPlace = null; refreshCard = null; putNote(null);
  const c = $('card');
  c.replaceChildren(h('button', { class: 'close', 'aria-label': 'Close', onclick: putAway }, '✕'), ...(kids.filter(Boolean) as Node[]));
  c.hidden = false;
}

const putAway = () => { const inside = $('note-acts').contains(document.activeElement); hideCard(); highlight(null); if (inside) $('d-menu').focus({ preventScroll: true }); };

/** What a phone shows in place of the card just opened: a few words beside the thing, and what can be done with it at the foot of the screen. */
interface Note { at: () => Anchor | null; title: string; lines: (() => string)[]; acts: (HTMLElement | false | null | undefined)[]; refresh?: () => void }
let note: Note | null = null;
function putNote(n: Note | null) {
  note = n;
  document.body.classList.toggle('noted', !!n);
  if (!n) return;
  $('note-said').textContent = n.title;
  $('note').replaceChildren(h('strong', {}, n.title), ...n.lines.map((l) => h('span', {}, l())));
  $('note-acts').replaceChildren(...n.acts.filter((a): a is HTMLElement => !!a),
    h('button', { onclick: () => { putNote(null); $('card').querySelector<HTMLElement>('.close')?.focus({ preventScroll: true }); } }, 'More'),
    h('button', { class: 'round', 'aria-label': 'Close', onclick: putAway }, '✕'));
}
/** Opens the card again with news in it, and at full length if it was. */
function renewCard(open: () => void) {
  const full = !note;
  open();
  if (full) putNote(null);
}
function refreshNote() {
  if (!note) return;
  const spans = $('note').querySelectorAll('span');
  note.lines.forEach((l, i) => { const now = l(); if (spans[i].textContent !== now) spans[i].textContent = now; });
  note.refresh?.();
}
/** Keeps the words beside what they are about. */
function moveNote() {
  if (!note || !phone) return;
  const el = $('note'), at = note.at(), { x, y, side } = placeNote(at, el.offsetWidth, el.offsetHeight, { w: cssW, h: cssH, top: 48, bottom: cssH - $('note-acts').getBoundingClientRect().top + 10 });
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  el.dataset.side = side;
}
/** Where something at a place in space is on screen. */
const anchorOf = (pos: Vec3, gap: number): Anchor | null => { const s = project(dirTo(pos)); return s && { ...s, gap }; };

function badge(origin: SkyCulture['origin']) {
  return h('span', { class: 'badge ' + (origin === 'ai' ? 'ai' : origin === 'mine' ? 'mine' : '') }, ORIGIN_LABEL[origin]);
}

/** The name a star has in the culture on show, if that people named it. */
const localName = (i: number) => active?.stars?.find((s) => s.star === cat.ids[i]);

function showStarCard(i: number) {
  deep?.hold('card', [cat.ids[i]]);
  const dist = () => len(sub(starPos(cat, i), cam.pos));
  const magnitude = liveLine('', () => `Magnitude ${fmtMag(apparentMagnitude(starAbsMag(cat, i), dist()))}`), away = liveLine('', () => `${fmtLy(dist())} from you`);
  const n = cat.names[i];
  const fig = figureOfStar(i);
  highlight(fig);
  const local = localName(i), circle = orbitButton(fig);
  const facts = [
    local && starName(cat, i), n?.[2] ? `spectral type ${n[2]}` : '', cat.hips[i] && starName(cat, i) !== `HIP ${cat.hips[i]}` ? `HIP ${cat.hips[i]}` : '',
  ].filter(Boolean).join(' · ');
  card(
    h('h3', {}, local?.name ?? starName(cat, i)),
    magnitude.el,
    away.el,
    facts && h('p', { class: 'muted' }, facts),
    local && h('p', { class: 'muted' }, `Named by ${active!.name}${len(sub(active!.vantage.pos, cam.pos)) > NEAR ? ', as seen from their home' : ''} `, badge(active!.origin)),
    local?.note && h('p', { class: 'story' }, local.note),
    fig && h('p', {}, h('strong', {}, fig.c.name), fig.c.native ? ` · ${fig.c.native}` : '', active ? ` · ${active.name}` : ''),
    fig?.c.story && h('p', { class: 'story' }, fig.c.story),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => flyToStar(i) }, 'Fly to this star'), circle?.el),
  );
  refreshCard = () => { magnitude.refresh(); away.refresh(); circle?.refresh(); };
  const short = fig && orbitButton(fig, `Circle ${fig.c.name}`, 'Stop circling');
  putNote({ at: () => anchorOf(starPos(cat, i), 18), title: local?.name ?? starName(cat, i), lines: [() => magnitude.el.textContent!, () => away.el.textContent!],
    acts: [h('button', { class: 'primary', onclick: () => flyToStar(i) }, 'Fly there'), short?.el], refresh: short?.refresh });
}

/** The object whose card is open. */
let shownObject: SkyObject | null = null;
/** The figure whose own card is open. */
let shownFigure: Figure | null = null;
/** The place whose card is open. */
let shownPlace: Place | null = null;
/** Those that can be seen at the time shown. */
const objectsNow = () => (nebulae ? OBJECTS.filter((o) => existsAt(o, clock.years) && (nebulae!.ready || o.kind === 'galaxy')) : []);

/** Half the height an object takes up on screen, in CSS pixels, or null when the visitor is inside it. */
function sizeOnScreen(o: SkyObject) {
  const d = len(sub(o.pos, cam.pos));
  return d > o.r * 1.1 ? (visibleRadius(o) / d) * cssH / 2 / Math.tan((cam.fov * Math.PI) / 360) : null;
}

function showObjectCard(o: SkyObject) {
  selectedStar = -1; highlight(null);
  const galaxy = o.kind === 'galaxy';
  const away = liveLine('muted', () => `${fmtLy(len(sub(o.pos, cam.pos)))} from you · about ${o.across.toLocaleString()} ly across · ${o.also.split(' ')[0]}`);
  card(
    h('h3', {}, o.name),
    away.el,
    h('p', { class: 'story' }, o.what),
    h('p', { class: 'muted' }, galaxy ? 'Its place and size are real. The detail of its shape is imagined.' : 'Its place, its size and its outline from Earth are real. Its depth and finest detail are guesses.'),
    !galaxy && h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => flyToObject(o) }, 'Fly there')),
  );
  shownObject = o;
  refreshCard = away.refresh;
  putNote({ at: () => { const size = sizeOnScreen(o); return size === null ? null : anchorOf(o.pos, Math.max(size * 0.8, 14)); }, title: o.name, lines: [() => `${fmtLy(len(sub(o.pos, cam.pos)))} from you`],
    acts: [!galaxy && h('button', { class: 'primary', onclick: () => flyToObject(o) }, 'Fly there')] });
}

/** Stops where the whole of it is in view, zoomed out again if need be. */
function flyToObject(o: SkyObject) {
  const away = sub(cam.pos, o.pos), d = len(away), fov = Math.max(cam.fov, 50), stop = viewingDistance(o, fov, cssW / cssH);
  if (d < stop * 1.05) return toast('You are already here. Keep flying to go inside.');
  hideCard();
  flyTo(add(o.pos, scale(away, stop / d)), { lookAt: o.pos, fov });
}

/** Turns towards it, and zooms in when it would be too small to make out. */
function lookAtObject(o: SkyObject) {
  const fov = lookingFov(o, len(sub(o.pos, cam.pos)), cam.fov);
  flyTo([...cam.pos] as Vec3, { lookAt: o.pos, lower: lowerForCard(fov), fov });
  showObjectCard(o);
}

function showPlaceCard(place: Place) {
  const away = liveLine('muted', () => `${fmtLy(len(sub(place.pos, cam.pos)))} from you · ${place.cultures.length} sky culture${place.cultures.length > 1 ? 's' : ''} drawn here`);
  card(
    h('h3', {}, place.label),
    away.el,
    ...place.cultures.map((c) => h('button', { class: 'item', onclick: () => visit(place, c.id) },
      h('span', {}, c.name, h('small', {}, `${c.count} figure${c.count === 1 ? '' : 's'}`)), badge(c.origin))),
  );
  refreshCard = away.refresh;
  shownPlace = place;
  // Several to choose from need the list at once.
  const only = place.cultures.length === 1 && place.cultures[0];
  if (only) putNote({ at: () => anchorOf(place.pos, 18), title: only.name, lines: [() => `${ORIGIN_LABEL[only.origin]} · ${only.count} figure${only.count === 1 ? '' : 's'}`, () => `${fmtLy(len(sub(place.pos, cam.pos)))} from you`],
    acts: [h('button', { class: 'primary', onclick: () => visit(place, only.id) }, 'Fly there')] });
}

function showFigureCard(f: Figure) {
  selectedStar = -1; highlight(f);
  const circle = orbitButton(f);
  card(
    h('h3', {}, f.c.name),
    f.c.native && h('p', { class: 'muted' }, f.c.native),
    active && h('p', { class: 'muted' }, active.name, ' ', badge(active.origin)),
    h('p', { class: 'story' }, f.c.story ?? 'No story has been written for this figure yet.'),
    circle && h('div', { class: 'row' }, circle.el),
    active?.origin === 'mine' && h('div', { class: 'row' },
      h('button', { onclick: () => editFigure(f.c) }, 'Change lines'),
      h('button', { onclick: () => describeFigure(f.c) }, 'Rename'),
      h('button', { class: 'danger', onclick: () => deleteFigure(f.c) }, 'Delete')),
  );
  refreshCard = circle?.refresh ?? null;
  shownFigure = f;
  const short = orbitButton(f, 'Circle it');
  short?.el.classList.add('primary');
  putNote({ at: () => { const a = anchorOf(add(cam.pos, skyMiddle(f)), 0); return a && { ...a, over: true }; }, title: f.c.name, lines: f.c.native ? [() => f.c.native!] : [], acts: [short?.el], refresh: short?.refresh });
}

/** The way to the middle of a figure as it looks from here. */
function skyMiddle(f: Figure): Vec3 {
  let c: Vec3 = [0, 0, 0];
  for (const i of f.stars) c = add(c, dirTo(starPos(cat, i)));
  return normalize(c);
}

function lookAtFigure(f: Figure, lower = lowerForCard()) {
  if (!f.stars.length) return;
  flyTo([...cam.pos] as Vec3, { lookAt: add(cam.pos, skyMiddle(f)), lower });
}

// ---------- search ----------
interface Found { label: string; note: string; go: () => void; }
let found: Found[] = [], foundAt = 0;

/** How far below its target the view should aim so the target rests above an open card: only on an upright tablet, where the card covers the middle. */
/** The same for the drawing bar at the top: the figure rests in the middle of the sky left between the bar and the toolbar. */
function lowerForBar() {
  const top = $('editor-bar').getBoundingClientRect().bottom, bottom = $(phone ? 'dock' : 'toolbar').getBoundingClientRect().top;
  return -(((top + bottom) / 2 - cssH / 2) / cssH) * ((cam.fov * Math.PI) / 180);
}
const lowerForCard = (fov = cam.fov) => (cssH > cssW && !phone ? ((fov * Math.PI) / 180) * 0.22 : 0);

function lookAtStar(i: number) {
  // On an upright tablet the card covers the middle of the screen, so the star is brought to rest above it.
  if (len(sub(starPos(cat, i), cam.pos)) > 1e-6) flyTo([...cam.pos] as Vec3, { lookAt: starPos(cat, i), lower: lowerForCard() });
  selectedStar = i;
  showStarCard(i);
}

/** Lower case with single spaces for punctuation and one in front, so that a match starts at the start of a word. */
const plainWords = (s: string) => ' ' + s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function runSearch(query: string) {
  const q = query.trim().toLowerCase();
  found = [];
  if (q) {
    // Figures of the culture on show come first: there are few of them and their names are what is on screen.
    for (const f of figures) {
      if (found.length >= 3) break;
      if (f.fade >= 0.05 && (f.c.name.toLowerCase().includes(q) || f.c.native?.toLowerCase().includes(q))) {
        found.push({ label: f.c.name, note: `figure · ${active!.name}`, go: () => { highlight(f); showFigureCard(f); lookAtFigure(f); } });
      }
    }
    for (const s of active?.stars ?? []) {
      if (found.length >= 5) break;
      const i = starIdx(s.star);
      if (i >= 0 && plainWords(s.name).includes(plainWords(q))) found.push({ label: s.name, note: `star · ${active!.name}`, go: () => lookAtStar(i) });
    }
    const objects = searchObjects(q).filter((o) => objectsNow().includes(o)).map((o) => ({ label: o.name, note: fmtLy(len(sub(o.pos, cam.pos))), go: () => lookAtObject(o) }));
    if (rightThere(q)) found.push(...objects.slice(0, 8 - found.length));
    for (const hit of searchStars(cat, q, 8 - found.length - (rightThere(q) ? 0 : Math.min(2, objects.length)))) {
      found.push({ label: hit.label, note: fmtLy(len(sub(starPos(cat, hit.index), cam.pos))), go: () => lookAtStar(hit.index) });
    }
    if (!rightThere(q)) found.push(...objects.slice(0, 8 - found.length));
  }
  foundAt = 0;
  renderSearch(q.length > 0);
}

function renderSearch(typed: boolean) {
  $('search-results').replaceChildren(...(found.length
    ? found.map((f, i) => h('li', { role: 'option', id: `found-${i}`, 'aria-selected': String(i === foundAt), onclick: () => chooseFound(i) }, f.label, h('span', {}, f.note)))
    : typed ? [h('li', { class: 'none', role: 'status' }, 'No star, figure or nebula by that name.')] : []));
  const input = $('search-input');
  input.setAttribute('aria-expanded', String(found.length > 0));
  if (found.length) input.setAttribute('aria-activedescendant', `found-${foundAt}`); else input.removeAttribute('aria-activedescendant');
}

function chooseFound(i: number) {
  const f = found[i];
  if (!f) return;
  closeSearch();
  f.go();
}

function openSearch() {
  if (draw.on || place.on) return; // those modes use taps on stars for their own purpose
  $('search').hidden = false;
  const input = $<HTMLInputElement>('search-input');
  input.value = '';
  runSearch('');
  input.focus();
}
function closeSearch() { $('search').hidden = true; $<HTMLInputElement>('search-input').blur(); }

// ---------- time ----------
/** Moves every star to where it is `years` from now, and everything tied to stars with it. */
function setYears(years: number) {
  if (!clock.home || !clock.vel) return;
  clock.years = years;
  driftStars(cat.f32, clock.home, clock.vel, years);
  deep?.setYears(years);
  renderer.updateStars(cat);
  renderer.updateLineSet(lineSet, segmentBuffer(lineSegs));
  if (orbit && selectedFigure) orbit.aim = middleOf(selectedFigure);
  if (selectedFigure) renderer.updateLineSet(hiSet, segmentBuffer(segmentsOf(selectedFigure.c.lines)));
  for (const a of artworks) repin(a);
  updateFades(true);
  $('time-label').textContent = yearsLabel(years);
  $<HTMLInputElement>('time-years').value = String(years);
  $('time-now').toggleAttribute('disabled', !years);
  if (selectedStar >= 0 && !$('card').hidden) renewCard(() => showStarCard(selectedStar)); // its distance and brightness are for the sky on show
}

let motionFetch: Promise<void> | null = null;
/** Fetches the star motions once, however often the clock is opened while they are on their way. */
function loadMotion(): Promise<void> {
  return (motionFetch ??= (async () => {
    const res = await fetch('data/motion.bin');
    if (!res.ok) throw new Error(String(res.status));
    const vel = new Float32Array(await res.arrayBuffer());
    if (vel.length !== cat.base * 3) throw new Error('size');
    const home = new Float32Array(cat.base * 3);
    for (let i = 0; i < cat.base; i++) home.set(starPos(cat, i), i * 3);
    clock.home = home; clock.vel = vel;
  })().catch((e) => { motionFetch = null; throw e; }));
}

/**
 * Moves a picture's pins to where their stars are now. A star that has left its neighbours behind lets go of the picture
 * instead of pulling a spike out of it, and a picture that has lost too many pins is not shown.
 */
function repin(a: Artwork) {
  const rig = rigs.get(a);
  if (!rig) return;
  const then = rig.stars.map((i) => normalize(sub(homePos(i), rig.from)));
  const now = rig.stars.map((i) => normalize(sub(starPos(cat, i), rig.from)));
  const keep = heldPins(then, now);
  // What is left must still have roughly the shape the picture was pinned to, by the same measure that fades the lines.
  const held = keep.map((k) => rig.stars[k]);
  rig.show = keep.length < 3 || keep.length < rig.stars.length * 0.6 ? 0
    : fadeFor(distortion(shapeSignature(held.map(homePos), rig.from), shapeSignature(held.map((i) => starPos(cat, i)), rig.from)));
  a.pinPos = new Float32Array(keep.flatMap((k) => starPos(cat, rig.stars[k])));
  a.pinUv = new Float32Array(keep.flatMap((k) => [rig.uv[k * 2], rig.uv[k * 2 + 1]]));
  a.pinScale = keep.map((k) => rig.scale[k]);
}

async function openTime() {
  if (!$('time-bar').hidden) return closeTime();
  if (draw.on || place.on) return toast('Finish drawing first. Figures are drawn in today\'s sky.');
  $('time-bar').hidden = false;
  $('t-time').setAttribute('aria-pressed', 'true');
  const slider = $<HTMLInputElement>('time-years');
  if (clock.vel) { slider.disabled = false; return setYears(0); }
  slider.disabled = true;
  $('time-label').textContent = 'Fetching how the stars move…';
  try {
    await loadMotion();
    slider.disabled = false;
    if ($('time-bar').hidden) return; // closed while fetching
    setYears(0);
  } catch {
    if ($('time-bar').hidden) return;
    closeTime();
    toast('The star motions could not be fetched. Check your connection and try again.');
  }
}

/** Closing the clock puts the sky back to today, so nobody is left in another age without knowing. */
function closeTime() {
  $('time-bar').hidden = true;
  $('t-time').setAttribute('aria-pressed', 'false');
  if (clock.years) setYears(0);
}

// ---------- drawing figures ----------
function setDraw(on: boolean, editing: Constellation | null = null) {
  if (on) { standStill(); closeTime(); } // figures are drawn standing still, in today's sky
  draw.on = on;
  draw.start = -1;
  draw.editing = on ? editing : null;
  // Changing a figure starts from its lines as they are; the saved figure is hidden until the change is saved or dropped.
  draw.segs = draw.editing ? segmentsOf(draw.editing.lines).filter(([a, b]) => starIdx(a) >= 0 && starIdx(b) >= 0) : [];
  renderer.updateLineSet(draftSet, segmentBuffer(draw.segs));
  $('ed-save').textContent = draw.editing ? 'Save changes' : 'Save figure';
  $('editor-hint').textContent = draw.editing
    ? `Changing ${draw.editing.name}. Tap a star, then the next one, to add lines.`
    : 'Tap a star, then the next one. Tap the last star again to lift the pen.';
  updateFades(true);
  holdDraft();
  $('editor-bar').hidden = !on;
  $('t-draw').setAttribute('aria-pressed', String(on));
  overlay.classList.toggle('drawing', on);
  document.body.classList.toggle('busy', false);
  if (on) hideCard();
}

/** Ends any flight, glide or circling where the visitor is. */
function standStill() { vel = [0, 0, 0]; warp = orbit = approach = null; }
function startDraw() {
  if (draw.on) return setDraw(false);
  standStill(); // a culture belongs to the spot where Draw was pressed
  closeTime(); // a new culture's place is named from today's sky
  if (active?.origin === 'mine') return setDraw(true);
  const mine = local.filter((c) => c.origin === 'mine');
  const name = h('input', { type: 'text', maxlength: 80, placeholder: 'e.g. The Lantern Sky' });
  const author = h('input', { type: 'text', maxlength: 80, placeholder: 'Your name (optional)', value: localStorage.getItem('yo.author') ?? '' });
  modal(
    h('h2', {}, 'Start a sky culture'),
    h('p', { class: 'muted' }, `Your figures will belong to this spot, ${placeLabel(cam.pos)}. From anywhere else the same stars form other shapes.`),
    h('label', {}, 'Name of your sky culture'), name,
    h('label', {}, 'Author'), author,
    mine.length > 0 && h('p', { class: 'muted' }, 'Or keep drawing in one of yours:'),
    ...mine.map((c) => h('button', { class: 'item', onclick: async () => { closeModal(); if (await activate(c.id)) setDraw(true); } }, c.name, badge('mine'))),
    h('div', { class: 'row' },
      h('button', { onclick: closeModal }, 'Cancel'),
      h('button', { class: 'primary', onclick: async () => {
        const c: SkyCulture = {
          format: 'youniverse-culture', v: 1, id: newId(), name: name.value.trim() || 'My sky culture', origin: 'mine',
          vantage: { pos: [...cam.pos] as Vec3, label: placeLabel(cam.pos), ...(cam.up === NORTH ? {} : { up: cam.up }) }, constellations: [],
        };
        if (author.value.trim()) { c.author = author.value.trim(); localStorage.setItem('yo.author', c.author); }
        local.push(c);
        await saveLocalCulture(c);
        rebuildPlaces();
        closeModal();
        if (await activate(c.id)) setDraw(true);
      } }, 'Start drawing')),
  );
}

/** Keeps the stars of the figure being drawn loaded, however far the visitor looks around. */
function holdDraft() { deep?.hold('draft', [...draw.segs.flat(), ...(draw.start >= 0 ? [cat.ids[draw.start]] : [])]); }

function drawTap(i: number) {
  if (draw.start < 0) { draw.start = i; holdDraft(); return; }
  if (draw.start === i) { draw.start = -1; return; }
  draw.segs.push([cat.ids[draw.start], cat.ids[i]]);
  draw.start = i;
  holdDraft();
  renderer.updateLineSet(draftSet, segmentBuffer(draw.segs));
}

function undoDraw() {
  if (draw.start >= 0 && !draw.segs.length) draw.start = -1;
  else if (draw.segs.length) { const [a] = draw.segs.pop()!; draw.start = starIdx(a); renderer.updateLineSet(draftSet, segmentBuffer(draw.segs)); }
}

/** Saves the culture on show after one of its figures changed, and redraws it. */
async function figuresChanged(message: string) {
  if (!active) return;
  await saveLocalCulture(active);
  rebuildPlaces();
  hideCard();
  await activate(active.id, true);
  toast(message);
}

function editFigure(k: Constellation) {
  if (k.lines.flat().some((s) => starIdx(s) < 0)) return toast('Some of this figure\'s stars are not loaded, so its lines cannot be changed right now. Check your connection.', 5000);
  const fig = figures.find((f) => f.c === k);
  hideCard();
  highlight(null); // the draft is the only copy on show
  closeDrawer();
  setDraw(true, k);
  if (fig) lookAtFigure(fig, lowerForBar());
}

function describeFigure(k: Constellation) {
  const name = h('input', { type: 'text', maxlength: 80, value: k.name });
  const story = h('textarea', { maxlength: 4000, placeholder: 'What does this figure mean? Who put it in the sky?' });
  story.value = k.story ?? '';
  modal(
    h('h2', {}, 'Name and story'),
    h('label', {}, 'Name'), name,
    h('label', {}, 'Its story'), story,
    h('div', { class: 'row' },
      h('button', { onclick: closeModal }, 'Cancel'),
      h('button', { class: 'primary', onclick: async () => {
        k.name = name.value.trim() || k.name;
        if (story.value.trim()) k.story = story.value.trim(); else delete k.story;
        closeModal();
        await figuresChanged(`${k.name} was updated.`);
      } }, 'Save')),
  );
}

function deleteFigure(k: Constellation) {
  modal(
    h('h2', {}, `Delete ${k.name}?`),
    h('p', { class: 'muted' }, k.artwork ? 'Its lines, story and artwork will be removed. This cannot be undone.' : 'Its lines and story will be removed. This cannot be undone.'),
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: closeModal }, 'Keep it'),
      h('button', { class: 'danger', onclick: async () => {
        closeModal();
        if (!active) return;
        active.constellations = active.constellations.filter((x) => x !== k);
        await figuresChanged(`${k.name} was deleted.`);
      } }, 'Delete')),
  );
}

async function saveFigure() {
  if (!draw.segs.length) return toast('Connect at least two stars first.');
  if (draw.editing) {
    // The name, story and artwork stay; only the lines change.
    const k = draw.editing;
    k.lines = polylinesOf(draw.segs);
    // Like a new figure, the lines belong to where they were drawn from.
    // A picture is rigged to the spot it was placed from, so that spot is kept while the figure has one.
    if (!k.artwork && active) { if (len(sub(cam.pos, active.vantage.pos)) > NEAR) k.from = [...cam.pos] as Vec3; else delete k.from; }
    const stars = new Set(k.lines.flat());
    const adrift = k.artwork?.anchors.some((a) => !stars.has(a.star));
    setDraw(false);
    return figuresChanged(adrift ? `${k.name} was updated. Its picture stays where it was; replace it if it no longer fits.` : `${k.name} was updated.`);
  }
  const name = h('input', { type: 'text', maxlength: 80, placeholder: 'e.g. The Heron' });
  const story = h('textarea', { maxlength: 4000, placeholder: 'What does this figure mean? Who put it in the sky?' });
  modal(
    h('h2', {}, 'Name your figure'),
    h('label', {}, 'Name'), name,
    h('label', {}, 'Its story'), story,
    h('div', { class: 'row' },
      h('button', { onclick: closeModal }, 'Back'),
      h('button', { class: 'primary', onclick: async () => {
        if (!active || active.origin !== 'mine') return;
        const k: Constellation = { id: newId(), name: name.value.trim() || 'Unnamed figure', lines: polylinesOf(draw.segs) };
        if (len(sub(cam.pos, active.vantage.pos)) > NEAR) k.from = [...cam.pos] as Vec3;
        if (story.value.trim()) k.story = story.value.trim();
        active.constellations.push(k);
        await saveLocalCulture(active);
        closeModal();
        setDraw(false);
        rebuildPlaces();
        await activate(active.id, true);
        toast(`${k.name} is now part of ${active.name}.`);
        const fig = figures.find((f) => f.c.id === k.id);
        if (fig && studioLayout(fig)) artStudio(fig, serverArt ? 'generate' : 'draw', true);
      } }, 'Save')),
  );
}

// ---------- artwork placement ----------
const place = { on: false, fig: null as Figure | null, src: '', x: 0, y: 0, w: 1, h: 1, size: 0.5, rot: 0 };

function layoutArt() {
  const img = $<HTMLImageElement>('art-place');
  const width = Math.min(cssW, cssH) * place.size;
  const height = width * (place.h / place.w);
  img.style.width = width + 'px';
  img.style.height = height + 'px';
  img.style.transform = `translate(${place.x - width / 2}px, ${place.y - height / 2}px) rotate(${place.rot}deg)`;
}

function beginArt(f: Figure, src: string) {
  closeTime(); // pictures are pinned in today's sky
  const img = $<HTMLImageElement>('art-place');
  img.onload = () => {
    closeTime(); // in case the clock was opened while the picture was on its way
    cssW = overlay.clientWidth; cssH = overlay.clientHeight;
    Object.assign(place, { on: true, fig: f, src, x: cssW / 2, y: cssH / 2, w: img.naturalWidth, h: img.naturalHeight, size: 0.5, rot: 0 });
    $<HTMLInputElement>('art-size').value = '0.5';
    $<HTMLInputElement>('art-rot').value = '0';
    img.hidden = false;
    $('art-bar').hidden = false;
    closeDrawer();
    hideCard();
    lookAtFigure(f);
    layoutArt();
  };
  img.onerror = () => toast('That picture could not be loaded.');
  img.src = src;
}

function endArt() {
  place.on = false;
  $('art-place').hidden = true;
  $('art-bar').hidden = true;
}

async function pinArt() {
  const f = place.fig;
  if (!f || !active || active.origin !== 'mine') return endArt();
  const p = proj();
  const pts = f.stars.slice(0, 40).map((i) => ({ i, s: project(dirTo(starPos(cat, i)), p) })).filter((q) => q.s) as { i: number; s: { x: number; y: number } }[];
  let best: typeof pts | null = null, bestArea = 0;
  for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) for (let c = b + 1; c < pts.length; c++) {
    const area = Math.abs((pts[b].s.x - pts[a].s.x) * (pts[c].s.y - pts[a].s.y) - (pts[c].s.x - pts[a].s.x) * (pts[b].s.y - pts[a].s.y));
    if (area > bestArea) { bestArea = area; best = [pts[a], pts[b], pts[c]]; }
  }
  if (!best || bestArea < 400) return toast('This figure needs three stars that are not in a straight line, all in view.');
  const width = Math.min(cssW, cssH) * place.size, height = width * (place.h / place.w);
  const r = (-place.rot * Math.PI) / 180, cr = Math.cos(r), sr = Math.sin(r);
  f.c.artwork = {
    src: place.src,
    anchors: best.map((q) => {
      const dx = q.s.x - place.x, dy = q.s.y - place.y;
      return { uv: [(dx * cr - dy * sr) / width + 0.5, (dx * sr + dy * cr) / height + 0.5] as [number, number], star: cat.ids[q.i] };
    }),
  };
  await saveLocalCulture(active);
  endArt();
  await activate(active.id, true);
  toast('Artwork pinned. It will stretch with the figure as you travel.');
}

let artTarget: Figure | null = null;

function chooseArt(f: Figure) {
  const url = h('input', { type: 'url', placeholder: 'https://…' });
  modal(
    h('h2', {}, `Artwork for ${f.c.name}`),
    h('p', { class: 'muted' }, 'A picture from a web address travels with your share link. An uploaded picture stays on this device and in exported files.'),
    h('div', { class: 'row', style: 'justify-content:flex-start' },
      serverArt && studioLayout(f) && h('button', { class: 'primary', onclick: () => artStudio(f, 'generate') }, 'Generate line art'),
      studioLayout(f) && h('button', { class: serverArt ? '' : 'primary', onclick: () => artStudio(f, 'draw') }, 'Draw it'),
      h('button', { onclick: () => {
        artTarget = f;
        $<HTMLInputElement>('file-art').click();
      } }, 'Upload a picture')),
    h('label', {}, 'Or a picture web address'), url,
    h('div', { class: 'row' },
      f.c.artwork && h('button', { class: 'danger', onclick: async () => { delete f.c.artwork; await saveLocalCulture(active!); closeModal(); activate(active!.id, true); } }, 'Remove artwork'),
      h('button', { onclick: closeModal }, 'Cancel'),
      h('button', { class: 'enter', onclick: () => { if (/^https:\/\//i.test(url.value.trim())) { closeModal(); beginArt(f, url.value.trim()); } else toast('Enter an https address.'); } }, 'Use address')),
  );
}

// ---------- artwork studio: generated line art, or draw it yourself ----------
const STUDIO = 512;

/** The figure's stars on the studio canvas, as seen from where it was drawn. Null when it cannot hold a picture. */
function studioLayout(f: Figure) {
  const l = figureLayout(f.stars.map((i) => normalize(sub(starPos(cat, i), f.from))), undefined, active?.vantage.up);
  return l && { ...l, px: l.points.map(([u, v]) => [u * STUDIO, v * STUDIO] as [number, number]) };
}

async function svgToPng(svg: string): Promise<string> {
  const img = new Image();
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = STUDIO;
  c.getContext('2d')!.drawImage(img, 0, 0, STUDIO, STUDIO);
  return c.toDataURL('image/png');
}

function artStudio(f: Figure, start: 'generate' | 'draw', justSaved = false) {
  closeTime();
  const layout = studioLayout(f);
  if (!layout || !active || active.origin !== 'mine') return;
  const culture = active;
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = STUDIO; return c; };
  const sky = mk(), ink = mk();
  const picture = h('img', { alt: '', draggable: 'false' }) as HTMLImageElement;
  const status = h('p', { class: 'muted studio-status' });
  const stage = h('div', { class: 'studio' }, sky, picture, ink);
  const buttons = h('div', { class: 'row' });
  const at = new Map(f.stars.map((i, n) => [cat.ids[i], layout.px[n]]));

  // Backdrop: the figure's own lines and stars, so the picture can be judged or drawn against them.
  const g = sky.getContext('2d')!;
  g.strokeStyle = 'rgba(170, 190, 255, 0.45)';
  g.lineWidth = 1.5;
  for (const poly of f.c.lines) {
    g.beginPath();
    poly.forEach((id, n) => { const p = at.get(id); if (p) n ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]); });
    g.stroke();
  }
  g.fillStyle = '#fff';
  for (const p of layout.px) { g.beginPath(); g.arc(p[0], p[1], 3.5, 0, Math.PI * 2); g.fill(); }

  const keep = async (src: string) => {
    f.c.artwork = { src, anchors: layout.anchors.map((n) => ({ uv: layout.points[n], star: cat.ids[f.stars[n]] })) };
    await saveLocalCulture(culture);
    closeModal();
    await activate(culture.id, true);
    toast('Artwork added. It bends with the figure as you travel.');
  };
  const skip = () => h('button', { onclick: closeModal }, justSaved ? 'No artwork' : 'Cancel');

  // --- draw it yourself ---
  const strokes: [number, number][][] = [];
  const pen = ink.getContext('2d')!;
  const repaint = () => {
    pen.clearRect(0, 0, STUDIO, STUDIO);
    pen.strokeStyle = '#cfe0ff'; pen.lineWidth = 3; pen.lineCap = 'round'; pen.lineJoin = 'round';
    for (const st of strokes) {
      pen.beginPath();
      st.forEach((p, n) => (n ? pen.lineTo(p[0], p[1]) : pen.moveTo(p[0], p[1])));
      if (st.length === 1) pen.lineTo(st[0][0] + 0.1, st[0][1]);
      pen.stroke();
    }
  };
  const spot = (e: PointerEvent): [number, number] => {
    const r = ink.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * STUDIO, ((e.clientY - r.top) / r.height) * STUDIO];
  };
  let drawing = false;
  ink.addEventListener('pointerdown', (e) => { if (!ink.classList.contains('on')) return; drawing = true; ink.setPointerCapture(e.pointerId); strokes.push([spot(e)]); repaint(); e.preventDefault(); });
  ink.addEventListener('pointermove', (e) => { if (drawing) { strokes[strokes.length - 1].push(spot(e)); repaint(); } });
  const lift = () => { drawing = false; };
  ink.addEventListener('pointerup', lift);
  ink.addEventListener('pointercancel', lift);

  const drawMode = () => {
    picture.hidden = true;
    ink.classList.add('on');
    status.textContent = 'Draw over your stars. The picture will be tied to every star of the figure.';
    buttons.replaceChildren(
      h('button', { onclick: () => { strokes.pop(); repaint(); } }, 'Undo'),
      h('button', { onclick: () => { strokes.length = 0; repaint(); } }, 'Clear'),
      skip(),
      h('button', { class: 'primary', onclick: () => (strokes.length ? keep(ink.toDataURL('image/png')) : toast('Draw something first.')) }, 'Save drawing'),
    );
  };

  // --- generated line art ---
  let run = 0;
  const generate = async () => {
    const mine = ++run;
    ink.classList.remove('on');
    picture.hidden = true;
    stage.classList.add('busy');
    status.textContent = 'Drawing line art for your figure…';
    buttons.replaceChildren(h('button', { onclick: drawMode }, 'Draw it myself'), skip());
    try {
      const res = await fetch('api/art/generate', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: f.c.name, story: f.c.story, culture: culture.description,
          stars: layout.px, lines: f.c.lines.map((poly) => poly.map((id) => f.stars.findIndex((i) => cat.ids[i] === id)).filter((n) => n >= 0)),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (mine !== run || $('modal').hidden || !stage.isConnected) return;
      if (!res.ok || typeof body.svg !== 'string') throw new Error(body.error || 'The drawing failed.');
      const png = await svgToPng(body.svg);
      if (mine !== run) return;
      picture.src = png;
      picture.hidden = false;
      status.textContent = 'Line art drawn by AI for your figure. Keep it, try again, or draw your own.';
      buttons.replaceChildren(
        h('button', { onclick: () => { run++; stage.classList.remove('busy'); drawMode(); } }, 'Discard and draw it myself'),
        h('button', { onclick: generate }, 'Try again'),
        skip(),
        h('button', { class: 'primary', onclick: () => keep(png) }, 'Keep'),
      );
    } catch (err) {
      if (mine !== run) return;
      status.textContent = err instanceof Error ? err.message : 'The drawing failed.';
      buttons.replaceChildren(h('button', { onclick: generate }, 'Try again'), h('button', { class: 'primary', onclick: drawMode }, 'Draw it myself'), skip());
    } finally {
      if (mine === run) stage.classList.remove('busy');
    }
  };

  modal(h('h2', {}, `Artwork for ${f.c.name}`), stage, status, buttons);
  if (start === 'generate') generate(); else drawMode();
}

async function downscale(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const webp = c.toDataURL('image/webp', 0.82);
  return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
}

// ---------- drawer ----------
/** Closes the culture list and, if focus was inside it, hands focus back to the button that opens it. */
function closeDrawer() {
  const d = $('drawer');
  if (d.hidden) return;
  const inside = d.contains(document.activeElement);
  d.hidden = true;
  if (inside) $(phone ? 'd-menu' : 't-cultures').focus({ preventScroll: true });
}
/** Lets a row that holds its own buttons be reached and pressed from the keyboard like a button. */
const rowKeys = { tabindex: '0', role: 'button', onkeydown: (e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } } };
function renderDrawer() {
  const body = $('drawer-body');
  const entries = allEntries().map((e) => ({ ...e, d: len(sub(e.vantage.pos, cam.pos)) })).sort((a, b) => a.d - b.d);
  const row = (e: (typeof entries)[number]) => h('button', { class: 'item' + (active?.id === e.id ? ' active' : ''), 'aria-pressed': String(active?.id === e.id), onclick: () => activate(active?.id === e.id ? null : e.id) },
    h('span', {}, e.name, h('small', {}, `${e.count} figure${e.count === 1 ? '' : 's'} · ${e.d <= NEAR ? 'drawn here' : fmtLy(e.d) + ' away, ' + (e.vantage.label ?? placeLabel(e.vantage.pos))}`)),
    badge(e.origin));
  const here = entries.filter((e) => e.d <= NEAR), away = entries.filter((e) => e.d > NEAR);
  const kids: Child[] = [];
  if (active) kids.push(cultureDetail(active));
  kids.push(h('h4', {}, 'Drawn where you are'));
  kids.push(...(here.length ? here.map(row) : [h('p', { class: 'muted' }, 'Nobody has drawn this sky yet. Press Draw to be the first.')]));
  kids.push(h('h4', {}, 'Elsewhere in the galaxy'), ...away.map(row));
  kids.push(h('h4', {}, 'Bring one in'), h('div', { class: 'row' },
    h('button', { onclick: () => { closeDrawer(); startDraw(); } }, 'Start a new culture'),
    h('button', { onclick: () => $('file-import').click() }, 'Import a file')));
  body.replaceChildren(...(kids.filter(Boolean) as Node[]));
}

function cultureDetail(c: SkyCulture): HTMLElement {
  const mine = c.origin === 'mine';
  const d = distanceToVantage(c);
  return h('div', {},
    h('h4', {}, 'Showing now'),
    h('p', {}, h('strong', {}, c.name), ' ', badge(c.origin)),
    c.origin === 'ai' && h('div', { class: 'notice' }, 'This sky culture was written by an AI. It is an invented example, not a human tradition.'),
    c.author && c.origin !== 'ai' && h('p', { class: 'muted' }, `By ${c.author}`),
    c.description && h('p', {}, c.description),
    h('p', { class: 'muted' }, `Drawn from ${c.vantage.label ?? placeLabel(c.vantage.pos)}` + (d > NEAR ? `, ${fmtLy(d)} from you. ` : '. '),
      d > NEAR && h('button', { class: 'link', onclick: () => { closeDrawer(); flyTo([...c.vantage.pos] as Vec3); } }, 'Go there')),
    c.vantage.up && len(c.vantage.pos) < 0.01 && dot(c.vantage.up, NORTH) < -0.5 && h('p', { class: 'muted' }, 'Shown with south up, as people in the Southern Hemisphere see it.'),
    c.license && h('p', { class: 'muted' }, `Licence: ${c.license}`),
    h('div', { class: 'row' },
      mine && serverOn && h('button', { class: 'primary', onclick: () => publishCulture(c) }, tokens[c.id] ? 'Publish changes' : 'Publish'),
      h('button', { onclick: () => shareCulture(c) }, 'Share link'),
      h('button', { onclick: () => exportCulture(c) }, 'Export file'),
      !mine && h('button', { onclick: () => forkCulture(c) }, 'Make my own version'),
      (mine || c.origin === 'shared' || local.includes(c)) && h('button', { class: 'danger', onclick: () => removeCulture(c) }, 'Delete')),
    h('h4', {}, `Figures (${c.constellations.length})`),
    // A row with its own buttons cannot itself be a button, so there the name is the button.
    ...figures.slice(0, 400).map((f) => h('div', { class: 'item', ...(mine ? {} : rowKeys), onclick: () => { lookAtFigure(f); showFigureCard(f); if (phone || innerWidth < 760) closeDrawer(); } },
      h(mine ? 'button' : 'span', mine ? { class: 'plain' } : {}, f.c.name, f.c.native ? h('small', {}, f.c.native) : null),
      mine ? h('span', { class: 'row' },
        h('button', { onclick: (e: Event) => { e.stopPropagation(); chooseArt(f); } }, f.c.artwork ? 'Art ✓' : 'Add art'),
        h('button', { class: 'danger', 'aria-label': `Delete ${f.c.name}`, onclick: (e: Event) => { e.stopPropagation(); deleteFigure(f.c); } }, '✕')) : null)),
  );
}

async function shareCulture(c: SkyCulture) {
  const published = serverOn && (registry.some((r) => r.id === c.id) && !bundled.has(c.id));
  const { culture, droppedArtwork: dropped } = forLink(c);
  const droppedArtwork = published ? 0 : dropped;
  const url = `${location.origin}${location.pathname}#${published ? 'p=' + c.id : 'c=' + (await encodeCulture(culture))}`;
  const field = h('input', { type: 'text', readonly: true, value: url });
  modal(
    h('h2', {}, `Share ${c.name}`),
    h('p', { class: 'muted' }, 'Anyone who opens this link gets the whole culture and is flown to where it was drawn.'),
    droppedArtwork > 0 && h('p', { class: 'muted' }, `${droppedArtwork} uploaded picture${droppedArtwork > 1 ? 's are' : ' is'} too large for a link. Use Export file to send artwork too.`),
    field,
    h('div', { class: 'row' },
      h('button', { onclick: closeModal }, 'Close'),
      h('button', { class: 'primary', onclick: async () => {
        try { await navigator.clipboard.writeText(url); toast('Link copied.'); } catch { field.select(); toast('Copy the selected link.'); }
      } }, 'Copy link')),
  );
}

function exportCulture(c: SkyCulture) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(c, null, 1)], { type: 'application/json' })), download: `${c.name.replace(/[^\w-]+/g, '_')}.skyculture.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function forkCulture(c: SkyCulture) {
  const copy: SkyCulture = JSON.parse(JSON.stringify(c));
  copy.id = newId();
  copy.origin = 'mine';
  copy.name = `${c.name} (my version)`;
  copy.description = `Based on ${c.origin === 'ai' ? 'the AI-generated culture' : 'the culture'} "${c.name}"${c.author ? ` by ${c.author}` : ''}. ${c.description ?? ''}`.trim();
  delete copy.author;
  local.push(copy);
  await saveLocalCulture(copy);
  rebuildPlaces();
  await activate(copy.id, true);
  toast('This copy is yours to change.');
}

async function publishCulture(c: SkyCulture) {
  if (!c.constellations.length) return toast('Draw at least one figure before publishing.');
  try {
    const res = await fetch(`api/cultures/${c.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', ...(tokens[c.id] ? { 'x-edit-token': tokens[c.id] } : {}) }, body: JSON.stringify(c),
    });
    const out = await res.json();
    if (!res.ok) return toast(out.error ?? 'Publishing failed.', 5000);
    if (out.token) { tokens[c.id] = out.token; localStorage.setItem('yo.tokens', JSON.stringify(tokens)); }
    await loadServerRegistry();
    renderDrawer();
    toast('Published. Your spot now blinks in everyone\'s sky, with your artwork.');
  } catch { toast('The server could not be reached.'); }
}

async function loadServerRegistry() {
  try {
    const res = await fetch('api/cultures');
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return;
    const list = (await res.json()) as RegistryEntry[];
    if (!Array.isArray(list)) return;
    serverOn = true;
    fetch('api/features').then((r) => r.json()).then((f) => { serverArt = !!f?.art; }).catch(() => null);
    registry = [...registry.filter((r) => bundled.has(r.id)), ...list.filter((r) => !bundled.has(r.id)).map((r) => ({ ...r, origin: r.origin === 'ai' ? 'ai' as const : 'shared' as const }))];
    for (const r of list) loaded.delete(r.id);
    rebuildPlaces();
  } catch { /* static hosting: no server, link sharing only */ }
}

async function removeCulture(c: SkyCulture) {
  const pub = tokens[c.id];
  if (!confirm(`Delete "${c.name}" from this device${pub ? ' and unpublish it' : ''}? This cannot be undone.`)) return;
  if (pub) {
    await fetch(`api/cultures/${c.id}`, { method: 'DELETE', headers: { 'x-edit-token': pub } }).catch(() => null);
    delete tokens[c.id];
    localStorage.setItem('yo.tokens', JSON.stringify(tokens));
    registry = registry.filter((r) => r.id !== c.id);
  }
  local = local.filter((x) => x !== c);
  await deleteLocalCulture(c.id);
  rebuildPlaces();
  await activate(null);
}

async function receiveCulture(raw: unknown, how: string) {
  const c = sanitizeCulture(raw, { knownStar: isStar });
  if (!c.constellations.length) throw new Error('The culture has no figures that match this star catalogue.');
  if (registry.some((r) => r.id === c.id)) c.id = newId();
  local = local.filter((x) => x.id !== c.id);
  local.push(c);
  await saveLocalCulture(c);
  rebuildPlaces();
  await activate(c.id, true);
  const d = distanceToVantage(c);
  modal(
    h('h2', {}, c.name), h('p', {}, badge(c.origin), c.author ? `  by ${c.author}` : ''),
    c.origin === 'ai' && h('div', { class: 'notice' }, 'This sky culture is marked as AI-generated.'),
    h('p', { class: 'muted' }, `${how} It has ${c.constellations.length} figure${c.constellations.length === 1 ? '' : 's'}, drawn ${fmtLy(d)} from where you are.`),
    c.description && h('p', {}, c.description),
    h('div', { class: 'row' },
      h('button', { onclick: closeModal }, 'Stay here'),
      h('button', { class: 'primary', onclick: () => { closeModal(); flyTo([...c.vantage.pos] as Vec3); } }, 'Fly there')),
  );
}

// ---------- welcome and help ----------
function helpList() {
  const touch = document.body.classList.contains('touch');
  return h('ul', {}, ...(touch
    ? ['Drag to look around, pinch to zoom.', `${phone ? 'Press Fly for the flight controls: the' : 'Use the'} pad on the left to fly, the arrows on the right to rise and sink.`, 'Tap a star to learn about it or fly to it. Tap a figure\'s name to learn about it, or circle it to see its true shape.', 'Tap a blinking marker to visit a sky culture someone drew there.', 'The small map shows where you are in the known sky, and how far it reaches ahead of you. Tap it for a large one, and tap a place there to fly to it.']
    : ['Drag to look around, scroll to zoom.', 'W A S D to fly, Q and E to sink and rise, hold Shift to go faster.', 'Click a star to learn about it or fly to it. Click a figure\'s name to learn about it, or circle it to see its true shape.', 'Click a blinking marker to visit a sky culture someone drew there.', 'The small map shows where you are in the known sky, and how far it reaches ahead of you. Click it or press M for a large one, and click a place there to fly to it.']
  ).map((t) => h('li', {}, t)));
}

function welcome() {
  measure(); // it opens before the first frame, and its words depend on the controls there are
  const hs = starIdx(profile.homeStar);
  modal(
    h('h2', {}, 'Welcome to YoUniverse'),
    h('p', {}, 'These are 120,000 real stars, and you can fly among them. Constellations belong to the place they were drawn from, so they bend as you travel.'),
    h('p', {}, `Your home is beside the star ${starName(cat, hs)}, ${fmtLy(len(profile.home))} from the Sun. Nobody on Earth sees this sky, so its constellations are yours to invent.`),
    helpList(),
    h('div', { class: 'row' },
      h('button', { onclick: closeModal }, 'Look around here'),
      h('button', { class: 'primary', onclick: () => { closeModal(); const earth = places.find((p) => len(p.pos) < 0.01); if (earth) visit(earth); } }, 'Fly to Earth first')),
  );
  profile.welcomed = true;
  localStorage.setItem('yo.profile', JSON.stringify(profile));
}

function help() {
  modal(h('h2', {}, 'How to fly'), helpList(),
    h('div', { class: 'row' }, h('button', { onclick: credits }, 'Credits and licences'), h('button', { class: 'primary', onclick: closeModal }, 'Close')));
}

const link = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

/** Whose work this is built on, and under which terms. Kept in step with the README. */
function credits() {
  const stellarium = 'https://github.com/Stellarium/stellarium-skycultures';
  modal(
    h('h2', {}, 'Credits and licences'),
    h('h3', {}, 'Stars'),
    deep && h('p', {}, `Another ${(deep.total / 1e6).toFixed(1)} million stars come from `, link('https://www.cosmos.esa.int/gaia', 'Gaia'), ', a mission of the European Space Agency (ESA/Gaia/DPAC), data release 3.'),
    h('p', {}, 'The glow of the Milky Way near Earth is the light of the stars measured by ', link('https://www.cosmos.esa.int/gaia', 'Gaia'), ' (ESA/Gaia/DPAC). Further out it is a model of the galaxy, with invented dust clouds.'),
    h('p', {}, 'Nebulae and galaxies stand at their published places, distances and sizes. The nebulae are drawn by hand after survey photographs, so from Earth they have their real outlines, colours and dark lanes. Their depth and finest detail are guesses.'),
    h('p', {}, 'Positions, brightness, colours and names of the others come from the ', link('https://github.com/astronexus/HYG-Database', 'HYG database'),
      ' by David Nash, and the motions used by Time from its version 4.1. Licence: ', link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA 4.0'),
      '. The data was repacked for this app; no values were changed.'),
    h('h3', {}, 'Traditional sky cultures'),
    h('p', {}, 'Lines, names and descriptions come from the ', link(stellarium, 'Stellarium sky cultures'), ' collection and were converted to this app\'s format.'),
    h('ul', {},
      ...registry.filter((r) => r.origin === 'traditional').map((r) => h('li', {}, `${r.name}: ${r.author}. ${(r.license ?? '').replace(/\.$/, '')}.`))),
    h('p', {}, 'Licence texts: ', link('https://creativecommons.org/licenses/by-sa/4.0/', 'CC BY-SA'), ', ', link('https://www.gnu.org/licenses/old-licenses/gpl-2.0.html', 'GNU GPL v2.0'), ', ',
      link('https://artlibre.org/licence/lal/en/', 'Free Art License'), '.'),
    h('h3', {}, 'AI-generated sky cultures'),
    h('p', {}, 'Cultures marked "AI-generated" were written and drawn by an AI for this app. They are invented examples, not human traditions.'),
    h('h3', {}, 'Cultures by explorers'),
    h('p', {}, 'A culture you open from a link or a file belongs to whoever made it. Its own page in Cultures shows the author and licence they gave.'),
    h('h3', {}, 'The app'),
    h('p', {}, 'YoUniverse is free software under the ', link('https://www.gnu.org/licenses/old-licenses/gpl-2.0.html', 'GNU General Public License'),
      ', version 2 or later. Its source is ', link('https://github.com/siyu6974/YoUniverse-web', 'on GitHub'), '.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: closeModal }, 'Close')),
  );
}

// ---------- input ----------
function bindInput() {
  const pts = new Map<number, { x: number; y: number }>();
  let moved = 0, downAt = 0, pinch = 0;
  overlay.addEventListener('pointerdown', (e) => {
    overlay.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pointer.type = e.pointerType;
    if (pts.size === 1) { moved = 0; downAt = performance.now(); }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); moved = 99; }
    overlay.classList.add('dragging');
  });
  overlay.addEventListener('pointermove', (e) => {
    pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true; pointer.type = e.pointerType;
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && dist > 0) cam.fov = clamp(cam.fov * (pinch / dist), 4, 100);
      pinch = dist;
      return;
    }
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6) {
      const k = pxToRad(1);
      // Circling, the hand turns the figure rather than the head: across the screen is half way round.
      if (orbit) { const turn = Math.PI / Math.min(cssW, cssH); return orbit.turn(-dx * turn, -dy * turn); }
      const c = Math.cos(cam.roll), s = Math.sin(cam.roll); // follow the hand even while the sky is turning over
      cam.yaw += (dx * c + dy * s) * k;
      cam.pitch = clamp(cam.pitch + (dy * c - dx * s) * k, -1.55, 1.55);
      if (warp) { warp.yaw1 = cam.yaw; warp.pitch1 = cam.pitch; warp.yaw0 = cam.yaw; warp.pitch0 = cam.pitch; }
    }
  });
  const up = (e: PointerEvent) => {
    const had = pts.delete(e.pointerId);
    if (!pts.size) overlay.classList.remove('dragging');
    if (had && !pts.size && moved <= 6 && performance.now() - downAt < 600) tap(e.clientX, e.clientY, e.pointerType);
  };
  overlay.addEventListener('pointerup', up);
  overlay.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); overlay.classList.remove('dragging'); });
  overlay.addEventListener('pointerleave', () => (pointer.inside = false));
  overlay.addEventListener('wheel', (e) => { e.preventDefault(); cam.fov = clamp(cam.fov * Math.exp(e.deltaY * 0.0012), 4, 100); }, { passive: false });

  // A held Enter or Space presses a button once, so focus handed back to an opener does not reopen what just closed.
  addEventListener('keydown', (e) => { if (e.repeat && (e.key === 'Enter' || e.key === ' ') && (e.target as HTMLElement).matches?.('button, [role="button"]')) e.preventDefault(); }, true);
  window.visualViewport?.addEventListener('resize', fitModal);
  window.visualViewport?.addEventListener('scroll', fitModal);
  addEventListener('keydown', (e) => {
    if (!$('modal').hidden) {
      // Escape closes a dialog, but not out from under text someone has typed or is still composing.
      const typed = (e.target as HTMLElement).matches?.('input[type="text"], input[type="url"], textarea') && (e.target as HTMLInputElement).value !== '';
      if (e.key === 'Escape' && !e.isComposing && !typed) closeModal(); else if (e.key === 'Tab') trapTab(e);
      // keyCode 229: Safari reports the Enter that confirms an IME candidate as already composed.
      else if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.repeat && enterSubmits((e.target as HTMLElement).tagName, (e.target as HTMLInputElement).type)) {
        e.preventDefault();
        // A dialog whose field belongs to another button than its main one marks that button "enter".
        ($('modal-box').querySelector<HTMLElement>('button.enter') ?? $('modal-box').querySelector<HTMLElement>('button.primary'))?.click();
      }
      return;
    }
    if (chart.open) return chart.key(e);
    if ((e.target as HTMLElement).matches?.('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (draw.on && (k === 'backspace' || (k === 'z' && (e.metaKey || e.ctrlKey) && !e.shiftKey))) { e.preventDefault(); if (!e.repeat) undoDraw(); return; }
    if (e.metaKey || e.ctrlKey) return; // a browser shortcut, not flight
    keys.add(k);
    if (k === '/') { e.preventDefault(); keys.delete(k); return openSearch(); }
    if (k === 'l') toggle('lines');
    else if (k === 'n') toggle('labels');
    else if (k === 'm') { if (!e.repeat && !$('map').hidden) { keys.delete(k); openChart(); } }
    else if (k === 'h') goHome();
    else if (k === 't') openTime();
    else if (k === '=' || k === '+' || k === '-') cam.fov = clamp(cam.fov * (k === '-' ? 1.15 : 1 / 1.15), 4, 100); // zoom without a wheel
    else if (k === 'escape') { if (document.body.classList.contains('menu')) openMenu(false); else if (draw.on) setDraw(false); else if (place.on) endArt(); else { hideCard(); highlight(null); selectedStar = -1; closeDrawer(); } }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k) && !(k === ' ' && (e.target as HTMLElement).matches?.('button, [role="button"]'))) e.preventDefault(); // Space still presses a button
  });
  addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  addEventListener('blur', () => keys.clear());

  // On-screen flight pad for touch devices.
  const joy = $('joystick'), knob = $('stick');
  forHolding(joy); forHolding($('updown'));
  let joyId = -1;
  const joyMove = (e: PointerEvent) => {
    const r = joy.getBoundingClientRect();
    let x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    stick.x = x; stick.y = -y;
    knob.style.transform = `translate(${x * 33}px, ${y * 33}px)`;
  };
  joy.addEventListener('pointerdown', (e) => { joyId = e.pointerId; joy.setPointerCapture(joyId); joyMove(e); });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) joyMove(e); });
  joyEnd = () => { joyId = -1; stick.x = stick.y = 0; knob.style.transform = ''; };
  joy.addEventListener('pointerup', joyEnd);
  joy.addEventListener('pointercancel', joyEnd);
  for (const b of document.querySelectorAll<HTMLElement>('#updown button')) {
    const v = b.dataset.move === 'up' ? 1 : -1;
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); stick.v = v; });
    b.addEventListener('pointerup', () => (stick.v = 0));
    b.addEventListener('pointercancel', () => (stick.v = 0));
  }

  // Artwork placement: drag the picture itself.
  const img = $('art-place');
  let artDrag = false;
  img.addEventListener('pointerdown', (e) => { artDrag = true; img.setPointerCapture(e.pointerId); });
  img.addEventListener('pointermove', (e) => { if (artDrag) { place.x += e.movementX; place.y += e.movementY; layoutArt(); } });
  img.addEventListener('pointerup', () => (artDrag = false));
  $('art-size').addEventListener('input', (e) => { place.size = +(e.target as HTMLInputElement).value; layoutArt(); });
  $('art-rot').addEventListener('input', (e) => { place.rot = +(e.target as HTMLInputElement).value; layoutArt(); });
  $('art-pin').addEventListener('click', pinArt);
  $('art-cancel').addEventListener('click', endArt);

  $('d-menu').addEventListener('click', () => openMenu(!document.body.classList.contains('menu')));
  $('d-fly').addEventListener('click', () => flyByHand(!document.body.classList.contains('flying')));
  // What opens something else, or sets off, also puts the menu away; switches leave it open.
  for (const b of document.querySelectorAll('#toolbar button:not([aria-pressed]), #t-time')) if (b.id !== 't-speed') b.addEventListener('click', () => openMenu(false));
  // A touch outside only closes it.
  addEventListener('pointerdown', (e) => { if (document.body.classList.contains('menu') && !(e.target as HTMLElement).closest('#toolbar, #d-menu')) { openMenu(false); if (e.target === overlay) e.stopPropagation(); } }, true);
  $('t-search').addEventListener('click', openSearch);
  $('t-lines').addEventListener('click', () => toggle('lines'));
  $('t-labels').addEventListener('click', () => toggle('labels'));
  foldMap(!map.open);
  $('chart-hint').textContent = `Drag to turn, ${document.body.classList.contains('touch') ? 'pinch' : 'scroll'} to zoom, ${document.body.classList.contains('touch') ? 'tap' : 'click'} a place to fly there`;
  $('map').addEventListener('click', openChart);
  $('chart-fold').addEventListener('click', () => foldMap(map.open));
  $('t-art').addEventListener('click', () => toggle('art'));
  $('t-draw').addEventListener('click', startDraw);
  $('t-home').addEventListener('click', goHome);
  $('t-help').addEventListener('click', help);
  $('t-time').addEventListener('click', openTime);
  $<HTMLInputElement>('time-years').max = String(MAX_YEARS);
  $<HTMLInputElement>('time-years').min = String(-MAX_YEARS);
  // One move of the sky per frame, however many steps the slider reports in between.
  let wanted: number | null = null;
  $('time-years').addEventListener('input', (e) => {
    const first = wanted === null;
    wanted = Number((e.target as HTMLInputElement).value);
    if (first) requestAnimationFrame(() => { const y = wanted!; wanted = null; if (!$('time-bar').hidden) setYears(y); });
  });
  $('time-now').addEventListener('click', () => setYears(0));
  $('time-close').addEventListener('click', closeTime);
  $('t-speed').addEventListener('click', () => { speedIdx = (speedIdx + 1) % SPEEDS.length; $('t-speed').textContent = `${SPEEDS[speedIdx].toLocaleString()} ly/s`; });
  const openDrawer = () => { renderDrawer(); $('drawer').hidden = false; $('drawer-close').focus({ preventScroll: true }); };
  $('t-cultures').addEventListener('click', openDrawer);
  $('culture-chip').addEventListener('click', openDrawer);
  $('drawer-close').addEventListener('click', closeDrawer);
  $('ed-undo').addEventListener('click', undoDraw);
  $('ed-save').addEventListener('click', saveFigure);
  $('ed-cancel').addEventListener('click', () => setDraw(false));
  $('modal').addEventListener('pointerdown', (e) => { if (e.target === $('modal')) closeModal(); });
  $<HTMLInputElement>('file-import').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try { await receiveCulture(JSON.parse(await file.text()), 'Imported from a file.'); closeDrawer(); }
    catch (err) { toast(err instanceof Error ? err.message : 'That file could not be read.'); }
  });
  $<HTMLInputElement>('file-art').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement, file = input.files?.[0];
    input.value = '';
    if (!file || !artTarget) return;
    closeModal();
    try { beginArt(artTarget, await downscale(file)); } catch { toast('That picture could not be read.'); }
  });
  $('search-open').addEventListener('click', openSearch);
  const searchInput = $<HTMLInputElement>('search-input');
  searchInput.addEventListener('input', () => runSearch(searchInput.value));
  searchInput.addEventListener('keydown', (e) => {
    if (e.isComposing) return; // Enter is confirming a character, not choosing a result
    if (e.key === 'Escape') closeSearch();
    else if (e.key === 'Enter') chooseFound(foundAt);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (found.length) { foundAt = (foundAt + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length; renderSearch(true); }
    }
  });
  // Closes when the sky is touched, but not when a result is: results act on click, which comes after this.
  addEventListener('pointerdown', (e) => { if (!$('search').hidden && !(e.target as HTMLElement).closest('#search, #search-open')) closeSearch(); });
  addEventListener('hashchange', openSharedLink);
}

/** The menu of a phone, which is the toolbar of a larger screen. */
function openMenu(on: boolean) {
  if (!on && $('toolbar').contains(document.activeElement)) $('d-menu').focus({ preventScroll: true });
  document.body.classList.toggle('menu', on);
  $('d-menu').setAttribute('aria-expanded', String(on));
  $('d-menu').setAttribute('aria-label', on ? 'Close the menu' : 'Menu');
}
let joyEnd = () => {};
/** Shows or puts away a phone's flight pad. */
function flyByHand(on: boolean) {
  document.body.classList.toggle('flying', on);
  $('d-fly').setAttribute('aria-pressed', String(on));
  if (!on) { joyEnd(); stick.v = 0; }
}

function toggle(k: keyof typeof show) {
  show[k] = !show[k];
  lastFade = 0;
  $(`t-${k}`).setAttribute('aria-pressed', String(show[k]));
}

function tap(x: number, y: number, type: string) {
  if (place.on) return;
  const radius = type === 'mouse' ? 14 : 26;
  if (!draw.on) {
    const p = proj();
    for (const pl of places) {
      if (len(sub(pl.pos, cam.pos)) <= NEAR) continue;
      const s = project(dirTo(pl.pos), p);
      if (s && Math.hypot(s.x - x, s.y - y) < radius + 6) { selectedStar = -1; highlight(null); return showPlaceCard(pl); }
    }
  }
  const hit = starAt(x, y, radius);
  if (draw.on) { if (hit) drawTap(hit.index); return; }
  // The object whose middle or name is there, or else whose glow is.
  const p = proj(), around = objectsNow().flatMap((o): { o: SkyObject; px: number; size: number | null }[] => {
    const size = sizeOnScreen(o), s = size !== null && project(dirTo(o.pos), p);
    return size === null ? [{ o, px: Infinity, size }] : s ? [{ o, px: Math.hypot(s.x - x, s.y - y), size }] : [];
  });
  const middle = objectAt(around.filter((a) => a.size !== null && a.px < 8), 8, 8);
  const under = middle
    ?? objectNames.find((n) => Math.abs(n.x - x) < n.w + 6 && Math.abs(n.y - y) < 20)?.o
    ?? objectAt(around, radius, Math.min(cssW, cssH) / 2);
  const named = middle ? undefined : figureNames.find((n) => Math.abs(n.x - x) < n.w && Math.abs(n.y - y) < (type === 'mouse' ? 10 : 16))?.f;
  // A second tap on a star within an object is for the object.
  if (hit && !(under && hit.index === selectedStar)) {
    const at = starPos(cat, hit.index), s = project(dirTo(at), p), px = s ? Math.hypot(s.x - x, s.y - y) : 0;
    if (starWins(px, apparentMagnitude(starAbsMag(cat, hit.index), len(sub(at, cam.pos))), limitingMagnitude(cam.fov), named ? 0 : under ? around.find((a) => a.o === under)!.px : null)) {
      selectedStar = hit.index;
      return showStarCard(hit.index);
    }
  }
  if (named) return showFigureCard(named);
  // Inside an object every empty spot is a tap on it, so there a star's card is put away first.
  if (under && under !== shownObject && !(selectedStar >= 0 && sizeOnScreen(under) === null)) showObjectCard(under);
  else { selectedStar = -1; highlight(null); hideCard(); }
}

async function openSharedLink() {
  const pub = location.hash.match(/^#p=([a-f0-9]{16})$/);
  if (pub) {
    history.replaceState(null, '', location.pathname + location.search);
    const pl = places.find((p) => p.cultures.some((c) => c.id === pub[1]));
    if (!pl) { toast('That sky culture is no longer published.', 5000); return false; }
    await activate(pub[1], true);
    if (active && distanceToVantage(active) > NEAR) flyTo([...active.vantage.pos] as Vec3);
    return true;
  }
  const m = location.hash.match(/^#c=([\w-]+)$/);
  if (!m) return false;
  history.replaceState(null, '', location.pathname + location.search);
  try { await receiveCulture(await decodeCulture(m[1]), 'Someone shared this sky culture with you.'); return true; }
  catch (err) { toast(err instanceof Error ? err.message : 'That link could not be opened.', 5000); return false; }
}

// ---------- frame loop ----------
/** Visitors who asked their device for less motion start and stop at once. */
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let last = performance.now(), lastReadout = 0, lastCard = 0, hoverAt = 0, lastFade = 0;

/** Takes the size of the window, and whether that makes it a phone. */
function measure() {
  cssW = overlay.clientWidth; cssH = overlay.clientHeight;
  const small = document.body.classList.contains('touch') && Math.min(cssW, cssH) <= 560;
  if (small !== phone) { phone = small; map.seen = ''; document.body.classList.toggle('phone', phone); openMenu(false); flyByHand(false); }
}
function step(now: number) {
  const passed = (now - last) / 1000, dt = Math.min(0.1, passed);
  last = now;
  renderer.resize();
  measure();
  const odpr = Math.min(devicePixelRatio || 1, 2);
  if (overlay.width !== Math.round(cssW * odpr) || overlay.height !== Math.round(cssH * odpr)) { overlay.width = Math.round(cssW * odpr); overlay.height = Math.round(cssH * odpr); }

  if (turnOver) {
    const t = clamp((now - turnOver.t0) / 1600, 0, 1);
    cam.roll = turnOver.from * (1 - easeInOut(t));
    if (t >= 1) { cam.roll = 0; turnOver = null; }
  }

  // Flight
  const b = cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll);
  const hand = chart.open ? STILL : stick; // a finger may still rest on the pad as the map opens
  const fwd = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0) + hand.y;
  const side = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0) + hand.x;
  const vert = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0) + hand.v;
  const turn = (keys.has('arrowleft') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0), tilt = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  if (orbit) { if (turn || tilt) orbit.turn(turn * dt * 0.9, tilt * dt * 0.9); }
  else if (turn || tilt) { cam.yaw += turn * dt * 0.9 * (cam.fov / 60); cam.pitch = clamp(cam.pitch + tilt * dt * 0.9 * (cam.fov / 60), -1.55, 1.55); }
  const wish = add(add(scale(b.forward, fwd), scale(b.right, side)), scale(b.up, vert)), pushing = len(wish) > 0;
  const top = SPEEDS[speedIdx] * (keys.has('shift') ? 5 : 1), before = cam.pos;
  if (pushing) warp = orbit = approach = null; // and go on from the speed it had
  if (orbit) Object.assign(cam, orbit.step(dt, cam.up, lowerForCard()));
  else if (!warp) {
    const target = scale(wish, top);
    vel = calm.matches ? target : stepVelocity(vel, target, SPEEDS[speedIdx], dt);
    if (len(vel) > 0) cam.pos = add(cam.pos, scale(vel, dt));
  }
  const flown = !!warp;
  if (warp) {
    const t = clamp((now - warp.t0) / warp.dur, 0, 1), e = easeInOut(t), turnT = easeInOut(clamp((t - warp.turnAt) * 2.5, 0, 1));
    cam.pos = lerp(warp.from, warp.to, e);
    cam.yaw = warp.yaw0 + (warp.yaw1 - warp.yaw0) * turnT;
    cam.pitch = warp.pitch0 + (warp.pitch1 - warp.pitch0) * turnT;
    if (warp.fov) cam.fov = warp.fov[0] + (warp.fov[1] - warp.fov[0]) * e;
    if (t >= 1) { const done = warp.done; warp = null; done?.(); }
  }
  // The stars take the colour of the speed, on guided flights too, and change it softly.
  if (passed > 0 && !calm.matches) {
    const moved = sub(cam.pos, before), speed = orbit ? 0 : len(moved) / (flown ? passed : dt), had = cam.shift?.amount ?? 0;
    const amount = had + (shiftAt(speed) - had) * (1 - Math.exp(-dt / 0.15));
    cam.shift = amount > 0.004 ? { dir: len(moved) > 0 ? normalize(moved) : cam.shift?.dir ?? b.forward, amount } : undefined;
    if (flown) { const top = SPEEDS[speedIdx]; vel = warp ? scale(moved, Math.min(1, top / Math.max(speed, 1e-9)) / passed) : [0, 0, 0]; }
  }

  lookDeep(now);

  // Everything per-star happens on the GPU from here.
  milkyWay?.update(cam.pos, now);
  nebulae?.update(cam.pos, cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll), cam.fov, renderer.width / renderer.height, clock.years);
  renderer.begin();
  milkyWay?.draw(cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll), cam.fov, renderer.width / renderer.height, now);
  nebulae?.draw();
  if (now - lastFade > 90) { lastFade = now; updateFades(); }
  if (show.art) for (const a of artworks) {
    const fd = a.fade?.() ?? 1;
    if (fd <= 0.01) continue;
    const pins: Pin[] = a.pinScale.map((scale, i) => ({
      uv: [a.pinUv[i * 2], a.pinUv[i * 2 + 1]], scale,
      dir: normalize([a.pinPos[i * 3] - cam.pos[0], a.pinPos[i * 3 + 1] - cam.pos[1], a.pinPos[i * 3 + 2] - cam.pos[2]]),
    }));
    a.base = fitBase(pins);
    renderer.drawArtwork(cam, a, 0.3 * fd);
  }
  if (show.lines) {
    const ai = active?.origin === 'ai';
    renderer.drawLines(cam, lineSet, ai ? [1.0, 0.62, 0.85, 0.5] : [0.55, 0.7, 1.0, 0.5], 1.6);
  }
  if (show.lines || orbit) renderer.drawLines(cam, hiSet, [1.0, 0.82, 0.45, 0.9], 2.4);
  renderer.drawLines(cam, draftSet, [0.6, 1.0, 0.75, 0.95], 2.4);
  renderer.drawStars(cam);
  drawOverlay(now, odpr);
  updateMap(now);

  if (now - lastCard > 100) { lastCard = now; refreshCard?.(); refreshNote(); }
  if (now - lastReadout > 400) {
    lastReadout = now;
    const known = nearestStar(cat, cam.pos), other = deep && nearestStar(cat, cam.pos, deep.around(cam.pos, known.dist));
    const n = other && other.dist < known.dist ? other : known, sun = len(cam.pos);
    $('location').textContent = sun < 0.01 ? 'At the Sun, looking out from Earth\'s sky' : `${fmtLy(sun)} from the Sun · ${fmtLy(n.dist)} from ${starName(cat, n.index)}`;
    tellEdge(sun);
    updateChip();
  }
  if (pointer.inside && pointer.type === 'mouse' && now - hoverAt > 60 && !overlay.classList.contains('dragging')) {
    hoverAt = now;
    const view = [pointer.x, pointer.y, cam.pos[0], cam.pos[1], cam.pos[2], cam.yaw, cam.pitch, cam.roll, ...cam.up, cam.fov, cssW, cssH, clock.years];
    if (hoverChanged(hoverView, view)) hoverStar = starAt(pointer.x, pointer.y, 12)?.index ?? -1;
    hoverView = view;
  } else if (!pointer.inside || pointer.type !== 'mouse') { hoverStar = -1; hoverView = null; }
  requestAnimationFrame(step);
}

/** Parts of the page that names on the sky must not sit on. */
let solid: Element[] | undefined;

/** Nebulae and galaxies get their names once this large on screen, in CSS pixels from middle to edge. */
const NAMED = 6;
/** Where those names were last drawn: a tap on one is for its object. */
let objectNames: { o: SkyObject; x: number; y: number; w: number }[] = [], figureNames: { f: Figure; x: number; y: number; w: number }[] = [];

function drawOverlay(now: number, odpr: number) {
  ctx.setTransform(odpr, 0, 0, odpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  const p = proj();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Names give way in this order: the header, toolbar and card, then culture markers, the selected figure, other figures.
  type Box = { x: number; y: number; w: number; h: number };
  const boxes: Box[] = [];
  let noteBox: Box | null = null;
  moveNote();
  const free = (b: Box) => !boxes.some((o) => Math.abs(o.x - b.x) < o.w + b.w && Math.abs(o.y - b.y) < o.h + b.h);
  for (const el of (solid ??= [...document.querySelectorAll('#top .brand, #top .top-right, #toolbar, #card, #joystick, #updown, #map, #dock button, #note-acts, #note')])) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue; // not on screen (a closed card, or the flight pad on a desktop)
    boxes.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width / 2 + 6, h: r.height / 2 + 4 });
    if (el.id === 'note') noteBox = boxes[boxes.length - 1];
  }

  // Blinking beacons: places where a sky culture was drawn.
  const blink = 0.5 + 0.5 * Math.sin(now / 320);
  ctx.font = '12px system-ui, sans-serif';
  const beacons: { s: { x: number; y: number }; col: string; text: string; tx: number; ty: number }[] = [];
  for (const pl of places) {
    const d = len(sub(pl.pos, cam.pos));
    if (d <= NEAR) continue;
    const s = project(dirTo(pl.pos), p);
    if (!s || s.x < -20 || s.x > cssW + 20 || s.y < -20 || s.y > cssH + 20) continue;
    const ai = pl.cultures.every((c) => c.origin === 'ai'), noted = phone && note && pl === shownPlace; // its name is in the note
    const names = pl.cultures.length > 2 ? `${pl.label}: ${pl.cultures.length} sky cultures` : pl.cultures.map((c) => c.name + (c.origin === 'ai' ? ' (AI-generated)' : '')).join(', ');
    const text = `${names} · ${fmtLy(d)}`, w = ctx.measureText(text).width / 2;
    // The name stays whole on screen even when its marker is near an edge.
    const tx = w * 2 + 16 > cssW ? cssW / 2 : clamp(s.x, w + 8, cssW - w - 8);
    // Below the marker; if something is in the way there, above; if that is taken too, beside whatever blocks it.
    const below = { x: tx, y: s.y + 24, w: w + 6, h: 9 }, above = { ...below, y: s.y - 24 };
    let at = free(below) ? below : free(above) ? above : below;
    if (!free(at)) {
      const o = boxes.find((o) => Math.abs(o.x - at.x) < o.w + at.w && Math.abs(o.y - at.y) < o.h + at.h)!;
      const right = { ...at, x: o.x + o.w + at.w + 2 }, left = { ...at, x: o.x - o.w - at.w - 2 };
      if (right.x + w + 8 <= cssW && free(right)) at = right;
      else if (left.x - w - 8 >= 0 && free(left)) at = left;
    }
    beacons.push({ s, col: ai ? '255,155,210' : '255,210,122', text: noted ? '' : text, tx: at.x, ty: at.y });
    if (!noted) boxes.push(at);
    boxes.push({ x: s.x, y: s.y, w: 12, h: 12 });
  }

  figureNames = [];
  if (show.labels && active) {
    ctx.font = '12.5px system-ui, sans-serif';
    const order = selectedFigure ? [selectedFigure, ...figures.filter((f) => f !== selectedFigure)] : figures;
    for (const f of order) {
      const circled = orbit && f === selectedFigure;
      if (!f.stars.length || (f.fade < 0.05 && !circled)) continue;
      if (phone && note && f === shownFigure) continue; // its name is in the note
      const s = project(skyMiddle(f), p);
      if (!s || s.x < 0 || s.x > cssW || s.y < 0 || s.y > cssH) continue;
      const sel = f === selectedFigure;
      const half = ctx.measureText(f.c.name).width / 2;
      // A name near the side of the screen slides inwards instead of being cut off.
      const box = { x: half * 2 + 12 > cssW ? s.x : clamp(s.x, half + 6, cssW - half - 6), y: s.y, w: half + 6, h: 8 };
      // The chosen one is always named, but not across the words about its star.
      if (sel && noteBox && Math.abs(noteBox.x - box.x) < noteBox.w + box.w && Math.abs(noteBox.y - box.y) < noteBox.h + box.h) box.y = noteBox.y + noteBox.h + box.h + 2;
      if (!sel && !free(box)) continue;
      boxes.push(box);
      ctx.globalAlpha = circled ? 1 : f.fade;
      ctx.fillStyle = sel ? 'rgba(255,214,130,0.98)' : active.origin === 'ai' ? 'rgba(255,175,220,0.72)' : 'rgba(170,195,255,0.7)';
      ctx.fillText(f.c.name, box.x, box.y);
      if (ctx.globalAlpha > 0.2) figureNames.push({ f, ...box });
      ctx.globalAlpha = 1;
    }
  }

  objectNames = [];
  if (show.labels && !draw.on && !place.on) {
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,190,180,0.75)';
    for (const o of objectsNow()) {
      if (phone && note && o === shownObject) continue; // its name is in the note
      const size = sizeOnScreen(o), s = size !== null && size >= NAMED && project(dirTo(o.pos), p);
      if (!s || s.x < 0 || s.x > cssW) continue;
      const half = ctx.measureText(o.name).width / 2, box = { x: clamp(s.x, half + 6, Math.max(half + 6, cssW - half - 6)), y: s.y + size + 12, w: half + 6, h: 8 };
      if (box.y > cssH || !free(box)) continue;
      boxes.push(box);
      ctx.fillText(o.name, box.x, box.y);
      objectNames.push({ o, ...box });
    }
  }

  ctx.font = '12px system-ui, sans-serif';
  for (const { s, col, text, tx, ty } of beacons) {
    ctx.strokeStyle = `rgba(${col},${0.35 + 0.65 * blink})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, 7 + 4 * blink, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = `rgba(${col},${0.5 + 0.5 * blink})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(${col},0.85)`;
    ctx.fillText(text, tx, ty);
  }

  // Home marker
  const hd = len(sub(profile.home, cam.pos));
  if (hd > NEAR) {
    const s = project(dirTo(profile.home), p);
    if (s) {
      ctx.strokeStyle = 'rgba(140,255,190,0.8)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(s.x - 5, s.y - 5, 10, 10);
      ctx.fillStyle = 'rgba(140,255,190,0.85)';
      const text = `Home · ${fmtLy(hd)}`, w = ctx.measureText(text).width / 2 + 6;
      if (!noteBox || Math.abs(noteBox.x - s.x) >= noteBox.w + w || Math.abs(noteBox.y - s.y + 16) >= noteBox.h + 8) ctx.fillText(text, s.x, s.y - 16);
    }
  }

  const ring = (i: number, r: number, style: string) => {
    const s = project(dirTo(starPos(cat, i)), p);
    if (!s) return null;
    ctx.strokeStyle = style; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, Math.PI * 2); ctx.stroke();
    return s;
  };
  if (selectedStar >= 0) ring(selectedStar, 11, 'rgba(255,214,130,0.95)');
  if (hoverStar >= 0 && hoverStar !== selectedStar) {
    const s = ring(hoverStar, 9, 'rgba(255,255,255,0.55)');
    if (s) { ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillText(localName(hoverStar)?.name ?? starName(cat, hoverStar), s.x, s.y - 18); }
  }
  if (draw.on && draw.start >= 0) {
    const s = ring(draw.start, 12, 'rgba(150,255,190,0.95)');
    if (s && pointer.inside && pointer.type === 'mouse') {
      ctx.strokeStyle = 'rgba(150,255,190,0.6)'; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(pointer.x, pointer.y); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

// ---------- boot ----------
/** Development only, used by scripts/shots.mjs and `?scene=`: jump straight to a fixed view with no flight animation. */
async function devScene(s: { pos: Vec3; look?: number; fov?: number; culture?: string | null; years?: number }) {
  warp = orbit = null; vel = [0, 0, 0]; hideCard(); closeModal();
  cam.pos = [...s.pos] as Vec3; cam.fov = s.fov ?? 60; cam.up = NORTH; cam.roll = 0;
  if (s.look !== undefined && starIdx(s.look) >= 0) Object.assign(cam, yawPitchOf(normalize(sub(starPos(cat, starIdx(s.look)), cam.pos)), cam.up));
  await activate(s.culture ?? null, true);
  cam.roll = 0; turnOver = null;
  if (s.years) { if ($('time-bar').hidden) await openTime(); setYears(s.years); } else closeTime();
}

function bootFailed(title: string, note: string, retry = false) {
  $('loading-title').textContent = title;
  $('loading-bar').hidden = true;
  $('loading-note').textContent = note; $('loading-note').hidden = false;
  $('loading-retry').hidden = !retry;
  $('loading-retry').onclick = () => location.reload();
  $('loading').setAttribute('role', 'alert');
  if (retry) $('loading-retry').focus();
}

async function boot() {
  if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  try {
    renderer = new Renderer($<HTMLCanvasElement>('gl'));
  } catch (err) {
    console.error(err);
    return document.createElement('canvas').getContext('webgl2')
      ? bootFailed('The sky could not be drawn', 'Something went wrong while setting up the picture on this device. Reloading may help.', true)
      : bootFailed('Your browser cannot draw this sky', 'YoUniverse needs WebGL2, which this browser does not have or has switched off. A current Chrome, Firefox, Safari or Edge will work.');
  }
  try {
    cat = await loadCatalog('data/', (share) => {
      const pct = Math.round(share * 100);
      $('loading-fill').style.width = `${pct}%`;
      $('loading-bar').setAttribute('aria-valuenow', String(pct));
    }, document.body.classList.contains('touch') ? 300_000 : 800_000);
  } catch (err) {
    console.error(err);
    return bootFailed('The stars could not be loaded', 'Check your connection and try again.', true);
  }
  renderer.setCatalog(cat);
  openDeepSky();
  // The sky works without its glow.
  try { milkyWay = new MilkyWay(renderer.gl, 'data/milky-way.jpg'); } catch (err) { console.error(err); }
  try { nebulae = new Nebulae(renderer.gl, document.body.classList.contains('touch') ? 420 : 720, 'data/nebulae.jpg'); } catch (err) { console.error(err); }
  lineSet = renderer.createLineSet(); hiSet = renderer.createLineSet(); draftSet = renderer.createLineSet();
  registry = await fetch('cultures/index.json').then((r) => r.json()).catch(() => []);
  for (const r of registry) bundled.add(r.id);
  local = await loadLocalCultures().catch(() => []);

  const saved = localStorage.getItem('yo.profile');
  profile = saved ? JSON.parse(saved) : pickHome();
  if (!saved) localStorage.setItem('yo.profile', JSON.stringify(profile));
  cam.pos = [...profile.home] as Vec3;
  const look = yawPitchOf(sub(starPos(cat, starIdx(profile.homeStar)), cam.pos));
  cam.yaw = look.yaw + 0.3; cam.pitch = clamp(look.pitch + 0.12, -1.5, 1.5);

  rebuildPlaces();
  await loadServerRegistry();
  setInterval(loadServerRegistry, 60_000);
  bindInput();
  $('loading').hidden = true;
  document.body.classList.remove('loading');
  chartStars();
  requestAnimationFrame(step);
  if (import.meta.env.DEV) Object.assign(window, { __yo: { cam, glow: () => milkyWay, nebulae: () => nebulae, deep: () => deep, cat: () => cat, visit: (id: string) => { const pl = places.find((p) => p.cultures.some((c) => c.id === id)); if (pl) visit(pl, id); }, places: () => places, art: (i: number, src: string) => beginArt(figures[i], src), look: (starId: number) => { Object.assign(cam, yawPitchOf(normalize(sub(starPos(cat, starIdx(starId)), cam.pos)), cam.up)); } , scene: devScene,
    // Puts the observer where a flight to a star ends.
    arrive: (id: number) => { const p = starPos(cat, starIdx(id)); cam.pos = add(p, scale(normalize(sub(cam.pos, p)), 0.05)); },
    // Used by scripts/shots.mjs: adds a culture as if this visitor had drawn it.
    own: async (c: SkyCulture) => { local.push(c); await saveLocalCulture(c); rebuildPlaces(); await activate(c.id, true); } } });

  // Development only: `?scene={"pos":[0,0,0],"look":26311,"culture":"western"}` opens a fixed view, for checks on real devices.
  const sceneParam = import.meta.env.DEV ? new URLSearchParams(location.search).get('scene') : null;
  if (sceneParam) { try { await devScene(JSON.parse(sceneParam)); } catch { toast('That scene could not be read.'); } return; }

  const shared = await openSharedLink();
  if (!shared) {
    const lastId = localStorage.getItem('yo.active');
    const here = allEntries().find((e) => len(sub(e.vantage.pos, cam.pos)) <= NEAR && (e.id === lastId || e.origin === 'mine'));
    if (here) await activate(here.id, true);
    if (!profile.welcomed) welcome();
  }
}

boot().catch((err) => {
  console.error(err);
  if (document.body.classList.contains('loading')) bootFailed('Something went wrong', 'The sky could not be started. Reloading may help.', true);
});
