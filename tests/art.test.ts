import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanSvg, validArtRequest } from '../server/art';
import { createApp } from '../server/index';
import { normalize, type Vec3 } from '../src/math';
import { figureLayout } from '../src/rig';

describe('cleaning generated line art', () => {
  it('keeps plain shapes and normalises the svg element', () => {
    const svg = cleanSvg('Here you go:\n<svg viewBox="0 0 10 10" onload="x()"><g stroke="#cfe0ff"><path d="M1 1 C 2 2 3 3 4 4" fill="none" onclick="x()"/><circle cx="5" cy="5" r="2"/></g></svg> Enjoy!');
    expect(svg).toBe('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><g stroke="#cfe0ff"><path d="M1 1 C 2 2 3 3 4 4" fill="none"/><circle cx="5" cy="5" r="2"/></g></svg>');
  });
  it('refuses drawings that carry anything but shapes', () => {
    for (const bad of [
      '<svg><script>alert(1)</script><path d="M0 0"/></svg>',
      '<svg><image href="https://example.com/x.png"/><path d="M0 0"/></svg>',
      '<svg><foreignObject><body/></foreignObject><path d="M0 0"/></svg>',
      '<svg><style>path{fill:url(x)}</style><path d="M0 0"/></svg>',
      '<svg><text>hi</text></svg>',
      '<svg></svg>',
      'no drawing here',
    ]) expect(cleanSvg(bad)).toBeNull();
  });
  it('drops attributes that could load something', () => {
    expect(cleanSvg('<svg><path d="M0 0" fill="url(#g)" stroke="javascript:1"/></svg>')).toContain('<path d="M0 0"/>');
  });
  it('checks requests', () => {
    expect(validArtRequest({ name: 'Heron', stars: [[1, 2], [3, 4], [5, 6]], lines: [[0, 1, 2]] })).toMatchObject({ name: 'Heron' });
    expect(validArtRequest({ name: 'Heron', stars: [[1, 2], [3, 4]], lines: [] })).toBeNull();
    expect(validArtRequest({ name: 'Heron', stars: [[1, 2], [3, 4], [5, 6]], lines: [[0, 9]] })).toBeNull();
    expect(validArtRequest({ name: '', stars: [[1, 2], [3, 4], [5, 6]], lines: [] })).toBeNull();
  });
});

describe('artwork endpoint', () => {
  const servers: ReturnType<typeof createApp>[] = [];
  const start = (drawArt?: Parameters<typeof createApp>[0]['drawArt']) => new Promise<string>((ok) => {
    const s = createApp({ dataDir: mkdtempSync(join(tmpdir(), 'yo-art-')), drawArt });
    servers.push(s);
    s.listen(0, () => ok(`http://localhost:${(s.address() as AddressInfo).port}`));
  });
  let on = '', off = '';
  const saved = { key: process.env.ANTHROPIC_API_KEY, tok: process.env.ANTHROPIC_AUTH_TOKEN };
  beforeAll(async () => {
    delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
    on = await start(async (r) => `<svg data-name="${r.name}"/>`);
    off = await start();
  });
  afterAll(() => {
    for (const s of servers) s.close();
    if (saved.key) process.env.ANTHROPIC_API_KEY = saved.key;
    if (saved.tok) process.env.ANTHROPIC_AUTH_TOKEN = saved.tok;
  });
  const post = (base: string, body: unknown) => fetch(`${base}/api/art/generate`, { method: 'POST', body: JSON.stringify(body) });
  const ok = { name: 'Heron', stars: [[1, 2], [300, 40], [50, 400]], lines: [[0, 1, 2]] };

  it('says whether a generator is available', async () => {
    expect(await (await fetch(`${on}/api/features`)).json()).toEqual({ art: true });
    expect(await (await fetch(`${off}/api/features`)).json()).toEqual({ art: false });
  });
  it('draws for a valid request and refuses the rest', async () => {
    expect(await (await post(on, ok)).json()).toEqual({ svg: '<svg data-name="Heron"/>' });
    expect((await post(on, { name: 'x' })).status).toBe(400);
    expect((await post(off, ok)).status).toBe(503);
  });
});

describe('figure layout', () => {
  const dirs: Vec3[] = ([[0.1, 1, 0.1], [-0.1, 1, 0.12], [0.02, 1, -0.15], [0.05, 1, 0]] as Vec3[]).map(normalize);
  it('fits the stars inside the middle of the canvas with north up', () => {
    const l = figureLayout(dirs)!;
    for (const [u, v] of l.points) { expect(u).toBeGreaterThan(0.15); expect(u).toBeLessThan(0.85); expect(v).toBeGreaterThan(0.15); expect(v).toBeLessThan(0.85); }
    expect(l.points[2][1]).toBeGreaterThan(l.points[0][1]); // the southern star is lower on the canvas
    expect(new Set(l.anchors)).toEqual(new Set([0, 1, 2]));
  });
  it('gives up on stars in one line', () => {
    expect(figureLayout(([[0, 1, 0], [0, 1, 0.1], [0, 1, 0.2]] as Vec3[]).map(normalize))).toBeNull();
  });
});
