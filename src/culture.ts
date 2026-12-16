import type { Vec3 } from './math';

/** Where a culture comes from. "ai" cultures were written by an AI and are always labelled as such. */
export type Origin = 'traditional' | 'ai' | 'mine' | 'shared';

export interface ArtworkSpec {
  /** A relative bundled path, an https URL, or a data:image URL. */
  src: string;
  anchors: { uv: [number, number]; star: number }[];
}

export interface Constellation {
  id: string;
  name: string;
  native?: string;
  story?: string;
  /** Polylines of catalogue star ids. */
  lines: number[][];
  artwork?: ArtworkSpec;
  /** Where this figure was drawn from, when that differs from the culture's vantage point. */
  from?: Vec3;
}

export interface Vantage {
  /** The place in the galaxy the figures were drawn from, in light-years from the Sun. */
  pos: Vec3;
  label?: string;
  /** Which way was up for the people who drew them, as a direction. Celestial north when left out. */
  up?: Vec3;
}

/** What a people call a star, and what they say about it. */
export interface NamedStar { star: number; name: string; note?: string }

export interface SkyCulture {
  format: 'youniverse-culture';
  v: 1;
  id: string;
  name: string;
  author?: string;
  description?: string;
  origin: Origin;
  license?: string;
  source?: string;
  vantage: Vantage;
  stars?: NamedStar[];
  constellations: Constellation[];
}

export interface RegistryEntry {
  id: string; name: string; author?: string; license?: string; origin: Origin; vantage: Vantage; count: number; file: string;
}

export const ORIGIN_LABEL: Record<Origin, string> = {
  traditional: 'Traditional',
  ai: 'AI-generated',
  mine: 'Yours',
  shared: 'By another explorer',
};

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function safeArtSrc(src: unknown, allowBundled: boolean): string | undefined {
  if (typeof src !== 'string') return undefined;
  if (/^https:\/\//i.test(src) && src.length < 2000) return src;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
  if (/^api\/art\/[a-f0-9]{32}\.(png|jpeg|webp|gif)$/.test(src)) return src; // stored by the YoUniverse server
  if (allowBundled && /^cultures\/[\w./-]+$/.test(src) && !src.includes('..')) return src;
  return undefined;
}

/**
 * Validates untrusted culture data (from a share link or an imported file) and returns a clean copy.
 * Throws with a readable message when the data is not a culture.
 */
export function sanitizeCulture(raw: unknown, opts: { trusted?: boolean; knownStar?: (id: number) => boolean } = {}): SkyCulture {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== 'object' || r.format !== 'youniverse-culture') throw new Error('This is not a YoUniverse sky culture.');
  const vp = (r.vantage as { pos?: unknown; label?: unknown })?.pos;
  if (!Array.isArray(vp) || vp.length !== 3 || !vp.every(finite)) throw new Error('The culture has no valid vantage point.');
  if (!Array.isArray(r.constellations)) throw new Error('The culture has no constellations.');
  const known = opts.knownStar ?? (() => true);
  const constellations: Constellation[] = [];
  for (const c of r.constellations.slice(0, 600) as Record<string, unknown>[]) {
    if (!c || typeof c !== 'object' || !Array.isArray(c.lines)) continue;
    const lines: number[][] = [];
    for (const poly of c.lines.slice(0, 200)) {
      if (!Array.isArray(poly)) continue;
      const pts = poly.slice(0, 200).filter((x): x is number => Number.isInteger(x) && known(x as number));
      if (pts.length >= 2) lines.push(pts);
    }
    if (!lines.length) continue;
    const out: Constellation = { id: str(c.id, 64) ?? `c${constellations.length + 1}`, name: str(c.name, 80) ?? 'Unnamed', lines };
    const native = str(c.native, 120), story = str(c.story, 4000);
    if (native) out.native = native;
    if (story) out.story = story;
    if (Array.isArray(c.from) && c.from.length === 3 && c.from.every(finite)) out.from = [c.from[0], c.from[1], c.from[2]] as Vec3;
    const art = c.artwork as { src?: unknown; anchors?: unknown } | undefined;
    if (art && Array.isArray(art.anchors) && art.anchors.length >= 3) {
      const src = safeArtSrc(art.src, !!opts.trusted);
      const anchors = (art.anchors as { uv?: unknown; star?: unknown }[]).slice(0, 3).map((a) => ({
        uv: a?.uv as [number, number], star: a?.star as number,
      }));
      const ok = anchors.every((a) => Array.isArray(a.uv) && a.uv.length === 2 && a.uv.every(finite) && Number.isInteger(a.star) && known(a.star));
      if (src && ok) out.artwork = { src, anchors };
    }
    constellations.push(out);
  }
  let origin: Origin = r.origin === 'ai' ? 'ai' : 'shared';
  if (opts.trusted && (r.origin === 'traditional' || r.origin === 'mine' || r.origin === 'shared')) origin = r.origin;
  const culture: SkyCulture = {
    format: 'youniverse-culture', v: 1,
    id: str(r.id, 64) ?? newId(),
    name: str(r.name, 80) ?? 'Untitled sky culture',
    origin,
    vantage: { pos: [vp[0], vp[1], vp[2]] as Vec3 },
    constellations,
  };
  const label = str((r.vantage as { label?: unknown }).label, 80);
  if (label) culture.vantage.label = label;
  const up = (r.vantage as { up?: unknown }).up;
  if (Array.isArray(up) && up.length === 3 && up.every(finite)) {
    const l = Math.hypot(up[0], up[1], up[2]);
    if (l > 1e-6 && l < 1e6) culture.vantage.up = [up[0] / l, up[1] / l, up[2] / l];
  }
  if (Array.isArray(r.stars)) {
    const stars = new Map<number, NamedStar>();
    for (const s of r.stars.slice(0, 400) as Record<string, unknown>[]) {
      const name = str(s?.name, 60), note = str(s?.note, 300), star = s?.star as number;
      if (name && Number.isInteger(star) && known(star) && !stars.has(star)) stars.set(star, { star, name, ...(note ? { note } : {}) });
    }
    if (stars.size) culture.stars = [...stars.values()];
  }
  for (const k of ['author', 'description', 'license', 'source'] as const) {
    const v = str(r[k], k === 'description' ? 2000 : 300);
    if (v) culture[k] = v;
  }
  return culture;
}

export function newId(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---- Share links: the whole culture travels in the URL fragment, deflated and base64url-encoded. ----

const b64url = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const res = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream as unknown as TransformStream<Uint8Array, Uint8Array>));
  return new Uint8Array(await res.arrayBuffer());
}

/** Uploaded pictures (data URLs) are too large for a link, so links carry only artwork that lives at a URL. */
export function forLink(c: SkyCulture): { culture: SkyCulture; droppedArtwork: number } {
  let dropped = 0;
  const constellations = c.constellations.map((k) => {
    if (k.artwork && k.artwork.src.startsWith('data:')) {
      dropped++;
      const { artwork: _omit, ...rest } = k;
      return rest;
    }
    return k;
  });
  return { culture: { ...c, constellations }, droppedArtwork: dropped };
}

export async function encodeCulture(c: SkyCulture): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(c));
  return b64url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeCulture(code: string): Promise<unknown> {
  const bytes = await pipe(unb64url(code), new DecompressionStream('deflate-raw'));
  if (bytes.length > 4_000_000) throw new Error('The shared culture is too large.');
  return JSON.parse(new TextDecoder().decode(bytes));
}

// ---- Local storage of the visitor's own and received cultures (IndexedDB, so uploaded artwork fits). ----

const DB = 'youniverse', STORE = 'cultures';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const loadLocalCultures = () => tx<SkyCulture[]>('readonly', (s) => s.getAll());
export const saveLocalCulture = (c: SkyCulture) => tx('readwrite', (s) => s.put(c));
export const deleteLocalCulture = (id: string) => tx('readwrite', (s) => s.delete(id));

/** Turns polylines into unique undirected segments. */
export function segmentsOf(lines: number[][]): [number, number][] {
  const seen = new Set<string>(), out: [number, number][] = [];
  for (const poly of lines) for (let i = 0; i + 1 < poly.length; i++) {
    const a = poly[i], b = poly[i + 1];
    if (a === b) continue;
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!seen.has(key)) { seen.add(key); out.push([a, b]); }
  }
  return out;
}

/** Joins loose segments drawn in the editor into polylines, to keep saved cultures compact. */
export function polylinesOf(segments: [number, number][]): number[][] {
  const out: number[][] = [];
  for (const [a, b] of segments) {
    const last = out[out.length - 1];
    if (last && last[last.length - 1] === a) last.push(b);
    else out.push([a, b]);
  }
  return out;
}
