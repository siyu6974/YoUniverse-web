// YoUniverse server: serves the built web app and a tiny API for publishing sky cultures.
// Storage is plain files in DATA_DIR, so a single Docker volume holds everything.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { sanitizeCulture, type SkyCulture } from '../src/culture';
import { artGeneratorReady, generateArt, validArtRequest, type ArtRequest } from './art';

const MAX_BODY = 3_000_000, MAX_ART = 600_000, MAX_CULTURES = 20_000, WRITES_PER_HOUR = 30, DRAWINGS_PER_HOUR = 40;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.bin': 'application/octet-stream', '.webp': 'image/webp', '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

interface Stored { culture: SkyCulture; tokenHash: string; updated: string; }

export interface AppOptions {
  dataDir: string;
  staticDir?: string;
  /** Draws line art for a figure. Defaults to asking Claude when an API key is in the environment; tests pass their own. */
  drawArt?: (req: ArtRequest) => Promise<string>;
}

export function createApp(opts: AppOptions): Server {
  const drawArt = opts.drawArt ?? (artGeneratorReady() ? generateArt : undefined);
  const drawings = new Map<string, number[]>();
  const cultureDir = join(opts.dataDir, 'cultures'), artDir = join(opts.dataDir, 'art');
  mkdirSync(cultureDir, { recursive: true });
  mkdirSync(artDir, { recursive: true });

  // Known star ids, so published figures can only reference real catalogue stars.
  let knownStar: ((id: number) => boolean) | undefined;
  const metaPath = opts.staticDir && join(opts.staticDir, 'data', 'meta.bin');
  if (metaPath && existsSync(metaPath)) {
    const buf = readFileSync(metaPath), ids = new Set<number>();
    for (let o = 0; o + 8 <= buf.length; o += 8) ids.add(buf.readUInt32LE(o));
    // The deep sky's stars, when the site was built with them, have the ids of one unbroken range.
    let first = 0, total = 0;
    try { ({ first, total } = JSON.parse(readFileSync(join(opts.staticDir!, 'data', 'deep', 'index.json'), 'utf8'))); } catch { /* none */ }
    knownStar = (id) => ids.has(id) || (id >= first && id < first + total);
  }

  const index = new Map<string, Stored>();
  for (const f of readdirSync(cultureDir)) {
    if (!f.endsWith('.json')) continue;
    try { const s = JSON.parse(readFileSync(join(cultureDir, f), 'utf8')) as Stored; index.set(s.culture.id, s); } catch { /* skip unreadable file */ }
  }

  const writes = new Map<string, number[]>();
  const allowWrite = (ip: string) => {
    const now = Date.now(), list = (writes.get(ip) ?? []).filter((t) => now - t < 3_600_000);
    if (list.length >= WRITES_PER_HOUR) return false;
    list.push(now);
    writes.set(ip, list);
    return true;
  };

  const hash = (token: string) => createHash('sha256').update(token).digest('hex');
  const tokenOk = (s: Stored, token: unknown) => {
    if (typeof token !== 'string' || !token) return false;
    const a = Buffer.from(hash(token)), b = Buffer.from(s.tokenHash);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const json = (res: ServerResponse, code: number, body: unknown) => {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  const readBody = (req: IncomingMessage) => new Promise<Buffer>((ok, fail) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) { fail(new Error('too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', fail);
  });

  // Uploaded pictures arrive as data URLs inside the culture; they are stored as files and replaced by a path.
  function storeArtwork(c: SkyCulture) {
    for (const k of c.constellations) {
      const src = k.artwork?.src;
      if (!src) continue;
      const m = src.match(/^data:image\/(png|jpeg|webp|gif);base64,(.+)$/);
      if (m) {
        const bytes = Buffer.from(m[2], 'base64');
        if (bytes.length > MAX_ART) { delete k.artwork; continue; }
        const name = `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${m[1]}`;
        if (!existsSync(join(artDir, name))) writeFileSync(join(artDir, name), bytes);
        k.artwork!.src = `api/art/${name}`;
      } else if (src.startsWith('api/art/') && !existsSync(join(artDir, src.slice(8)))) delete k.artwork;
    }
  }

  function sendFile(res: ServerResponse, path: string, cache: string, range?: string) {
    const part = range?.match(/^bytes=(\d{1,12})-(\d{1,12})$/), size = part ? statSync(path).size : 0;
    if (part && +part[1] <= +part[2] && +part[1] < size) {
      const from = +part[1], to = Math.min(+part[2], size - 1);
      res.writeHead(206, {
        'content-type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream', 'content-length': to - from + 1,
        'content-range': `bytes ${from}-${to}/${size}`, 'cache-control': cache, 'x-content-type-options': 'nosniff',
      });
      pipeline(createReadStream(path, { start: from, end: to }), res, () => {}); // closes the file when the visitor leaves midway
      return;
    }
    res.writeHead(200, {
      'content-type': MIME[extname(path).toLowerCase()] ?? 'application/octet-stream', 'content-length': statSync(path).size,
      'cache-control': cache, 'x-content-type-options': 'nosniff',
    });
    res.end(readFileSync(path));
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string) {
    if (path === '/api/cultures' && req.method === 'GET') {
      return json(res, 200, [...index.values()].map(({ culture: c }) => ({
        id: c.id, name: c.name, author: c.author, origin: c.origin, vantage: c.vantage, count: c.constellations.length, file: `api/cultures/${c.id}`,
      })));
    }
    if (path === '/api/features' && req.method === 'GET') return json(res, 200, { art: !!drawArt });
    if (path === '/api/art/generate') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      if (!drawArt) return json(res, 503, { error: 'This server has no artwork generator.' });
      const ip = req.socket.remoteAddress ?? '?', now = Date.now(), list = (drawings.get(ip) ?? []).filter((t) => now - t < 3_600_000);
      if (list.length >= DRAWINGS_PER_HOUR) return json(res, 429, { error: 'Too many drawings from this address. Try again in an hour.' });
      let body: ArtRequest | null = null;
      try { body = validArtRequest(JSON.parse((await readBody(req)).toString('utf8'))); } catch { /* handled below */ }
      if (!body) return json(res, 400, { error: 'bad request' });
      list.push(now);
      drawings.set(ip, list);
      try { return json(res, 200, { svg: await drawArt(body) }); }
      catch (err) { return json(res, 502, { error: err instanceof Error ? err.message : 'The drawing failed.' }); }
    }
    const art = path.match(/^\/api\/art\/([a-f0-9]{32}\.(?:png|jpeg|webp|gif))$/);
    if (art && req.method === 'GET') {
      const p = join(artDir, art[1]);
      return existsSync(p) ? sendFile(res, p, 'public, max-age=31536000, immutable') : json(res, 404, { error: 'not found' });
    }
    const m = path.match(/^\/api\/cultures\/([a-f0-9]{16})$/);
    if (!m) return json(res, 404, { error: 'not found' });
    const id = m[1], existing = index.get(id), token = req.headers['x-edit-token'];
    if (req.method === 'GET') return existing ? json(res, 200, existing.culture) : json(res, 404, { error: 'not found' });
    if (req.method !== 'PUT' && req.method !== 'DELETE') return json(res, 405, { error: 'method not allowed' });
    if (!allowWrite(req.socket.remoteAddress ?? '?')) return json(res, 429, { error: 'Too many changes from this address. Try again in an hour.' });
    if (existing && !tokenOk(existing, token)) return json(res, 403, { error: 'This culture belongs to someone else.' });
    if (req.method === 'DELETE') {
      if (existing) { index.delete(id); unlinkSync(join(cultureDir, `${id}.json`)); }
      return json(res, 200, { ok: true });
    }
    if (!existing && index.size >= MAX_CULTURES) return json(res, 507, { error: 'The server is full.' });
    let culture: SkyCulture;
    try {
      culture = sanitizeCulture(JSON.parse((await readBody(req)).toString('utf8')), { knownStar });
    } catch (err) {
      return json(res, 400, { error: err instanceof Error ? err.message : 'bad request' });
    }
    if (!culture.constellations.length) return json(res, 400, { error: 'A culture needs at least one figure before it can be published.' });
    culture.id = id;
    storeArtwork(culture);
    const newToken = existing ? undefined : randomBytes(24).toString('hex');
    const stored: Stored = { culture, tokenHash: existing ? existing.tokenHash : hash(newToken!), updated: new Date().toISOString() };
    writeFileSync(join(cultureDir, `${id}.json`), JSON.stringify(stored));
    index.set(id, stored);
    return json(res, existing ? 200 : 201, { id, token: newToken });
  }

  return createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (path.startsWith('/api/')) {
      api(req, res, path).catch(() => { if (!res.headersSent) json(res, 500, { error: 'server error' }); });
      return;
    }
    if (!opts.staticDir || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(404); res.end(); return; }
    const root = resolve(opts.staticDir);
    let file = resolve(root, '.' + (path.endsWith('/') ? path + 'index.html' : path));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403); res.end(); return; }
    if (path.startsWith('/data/') && !existsSync(file)) { res.writeHead(404); res.end(); return; }
    if (!existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
    sendFile(res, file, file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache', req.headers.range);
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8080);
  const dataDir = process.env.DATA_DIR ?? './server-data', staticDir = process.env.STATIC_DIR ?? './dist';
  createApp({ dataDir, staticDir }).listen(port, () => console.log(`YoUniverse on http://localhost:${port} (data in ${dataDir})`));
}
