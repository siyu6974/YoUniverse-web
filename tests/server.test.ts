import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server/index';

const dir = mkdtempSync(join(tmpdir(), 'yo-'));
const app = createApp({ dataDir: dir });
let base = '';
beforeAll(() => new Promise<void>((r) => app.listen(0, () => { base = `http://localhost:${(app.address() as AddressInfo).port}`; r(); })));
afterAll(() => { app.close(); rmSync(dir, { recursive: true, force: true }); });

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const anchors = [{ uv: [0, 0], star: 1 }, { uv: [1, 0], star: 2 }, { uv: [0, 1], star: 3 }];
const culture = (name = 'Lantern Sky') => ({
  format: 'youniverse-culture', v: 1, id: 'ignored', name, origin: 'traditional', vantage: { pos: [1, 2, 3] },
  constellations: [{ id: 'k', name: 'Heron', lines: [[1, 2, 3]], artwork: { src: `data:image/png;base64,${png}`, anchors } }],
});
const put = (id: string, body: unknown, token?: string) => fetch(`${base}/api/cultures/${id}`, {
  method: 'PUT', headers: { 'content-type': 'application/json', ...(token ? { 'x-edit-token': token } : {}) }, body: JSON.stringify(body),
});

describe('server', () => {
  const id = 'a1b2c3d4e5f60718';
  let token = '';
  it('publishes a culture, stores its artwork as a file and lists it', async () => {
    const res = await put(id, culture());
    expect(res.status).toBe(201);
    token = (await res.json()).token;
    expect(token).toMatch(/^[a-f0-9]{48}$/);
    const list = await (await fetch(`${base}/api/cultures`)).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, name: 'Lantern Sky', origin: 'shared', count: 1 });
    const got = await (await fetch(`${base}/api/cultures/${id}`)).json();
    const src = got.constellations[0].artwork.src as string;
    expect(src).toMatch(/^api\/art\/[a-f0-9]{32}\.png$/);
    const img = await fetch(`${base}/${src}`);
    expect(img.headers.get('content-type')).toBe('image/png');
    expect(Buffer.from(await img.arrayBuffer()).toString('base64')).toBe(png);
  });
  it('lets only the owner change or delete it', async () => {
    expect((await put(id, culture('Hijack'))).status).toBe(403);
    expect((await put(id, culture('Hijack'), 'wrong')).status).toBe(403);
    expect((await put(id, culture('Renamed'), token)).status).toBe(200);
    expect((await (await fetch(`${base}/api/cultures/${id}`)).json()).name).toBe('Renamed');
    expect((await fetch(`${base}/api/cultures/${id}`, { method: 'DELETE' })).status).toBe(403);
    expect((await fetch(`${base}/api/cultures/${id}`, { method: 'DELETE', headers: { 'x-edit-token': token } })).status).toBe(200);
    expect(await (await fetch(`${base}/api/cultures`)).json()).toHaveLength(0);
  });
  it('rejects junk and bad ids', async () => {
    expect((await put('b1b2c3d4e5f60718', { hello: 1 })).status).toBe(400);
    expect((await put('../../etc/passwd', culture())).status).toBe(404);
    expect((await fetch(`${base}/api/art/..%2F..%2Fx.png`)).status).toBe(404);
  });
});
