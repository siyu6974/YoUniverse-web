/** The map of the known sky at full size: turned by dragging, zoomed, and a tap on something flies there. */
import { drawMap, fitting, headingOf, spotAt, type MapThing, type Spot, type Visitor } from './map';
import { clamp, type Vec3 } from './math';

export class Chart {
  private turn = 0.35; private tilt = 0.45; private zoom = 1;
  /** Held still while open, so that the map turns only by hand. */
  private ahead: Vec3 | null = null;
  private spots: Spot[] = [];
  private pts = new Map<number, { x: number; y: number }>();
  private mouse = true;
  private seen = '';
  private opener: HTMLElement | null = null;
  private canvas: HTMLCanvasElement;

  constructor(private box: HTMLElement, private close: HTMLButtonElement) {
    this.canvas = box.querySelector('canvas')!;
    close.addEventListener('click', () => this.hide());
    const pts = this.pts;
    let moved = 0, apart = 0;
    const gap = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    this.canvas.addEventListener('pointerdown', (e) => {
      this.canvas.setPointerCapture(e.pointerId);
      this.mouse = e.pointerType === 'mouse';
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) moved = 0; else { moved = 99; apart = gap(); }
    });
    this.canvas.addEventListener('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) { this.mouse = e.pointerType === 'mouse'; this.canvas.style.cursor = this.at(e)?.go ? 'pointer' : ''; return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (pts.size === 2) { const now = gap(); if (apart > 0 && now > 0) this.scale(now / apart); apart = now; return; }
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 6) this.roll(dx * 0.006, dy * 0.006);
    });
    const lift = (e: PointerEvent) => pts.delete(e.pointerId);
    this.canvas.addEventListener('pointerup', lift);
    this.canvas.addEventListener('pointercancel', lift);
    // On the click, not as the finger lifts: the click would follow and press whatever the closed map had covered.
    this.canvas.addEventListener('click', (e) => {
      const thing = moved > 6 ? undefined : this.at(e);
      if (thing?.go) { this.hide(); thing.go(); }
    });
    this.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.scale(Math.exp(-e.deltaY * 0.0012)); }, { passive: false });
  }

  get open() { return !this.box.hidden; }

  show() {
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.ahead = null; this.seen = ''; this.zoom = 1; this.turn = 0.35; this.tilt = 0.45;
    this.box.hidden = false;
    document.body.classList.add('charting');
    this.close.focus({ preventScroll: true });
  }
  hide() {
    if (!this.open) return;
    this.box.hidden = true;
    this.pts.clear(); // a drag cut short by a key
    document.body.classList.remove('charting');
    if (this.opener?.isConnected && this.opener.getClientRects().length) this.opener.focus({ preventScroll: true });
    this.opener = null;
  }

  /** Keys while it is open; it keeps all others from the sky behind it. */
  key(e: KeyboardEvent) {
    const k = e.key.toLowerCase(), step = 0.12;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (k === 'escape' || (k === 'm' && !e.repeat)) this.hide();
    else if (k === 'arrowleft' || k === 'arrowright') this.roll(k === 'arrowleft' ? -step : step, 0);
    else if (k === 'arrowup' || k === 'arrowdown') this.roll(0, k === 'arrowup' ? -step : step);
    else if (k === '+' || k === '=' || k === '-') this.scale(k === '-' ? 1 / 1.2 : 1.2);
    else if (k === 'tab') {
      const stops = [...this.box.querySelectorAll('button')], at = stops.indexOf(document.activeElement as HTMLButtonElement);
      stops[(at + (e.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else return;
    e.preventDefault();
  }

  private roll(turn: number, tilt: number) { this.turn += turn; this.tilt = clamp(this.tilt + tilt, 0.08, Math.PI / 2); }
  private scale(by: number) { this.zoom = clamp(this.zoom * by, 0.2, 8); }
  private at(e: MouseEvent): MapThing | undefined {
    const r = this.canvas.getBoundingClientRect();
    return spotAt(this.spots.filter((s) => s.thing.go), e.clientX - r.left, e.clientY - r.top, this.mouse ? 12 : 24);
  }

  /** Draws it again if anything changed; `stamp` stands for what the things depend on. */
  draw(v: Visitor, things: () => MapThing[], stamp: string) {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight, ratio = Math.min(devicePixelRatio || 1, 2);
    this.ahead ??= headingOf(v.forward);
    const seen = [...v.pos, ...v.forward, ...v.right, v.half, v.rim, this.turn, this.tilt, this.zoom, w, h, ratio, stamp].join();
    if (seen === this.seen || !w || !h) return;
    this.seen = seen;
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) { c.width = Math.round(w * ratio); c.height = Math.round(h * ratio); }
    const g = c.getContext('2d')!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.spots = drawMap(g, w, h, v, { ahead: this.ahead, turn: this.turn, tilt: this.tilt, k: fitting(Math.min(w / 2 - 16, h / 2 - 64), v.rim, v.pos) * this.zoom, x: w / 2, y: h / 2 }, things(), true);
  }
}
