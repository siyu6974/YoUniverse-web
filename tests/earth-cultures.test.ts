import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../', import.meta.url);
const read = (p: string) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
type Source = { constellations: { id: string; lines?: unknown[][]; common_name?: { english?: string; native?: string; pronounce?: string } }[] };
type Built = { constellations: { name: string; native?: string; lines: number[][] }[] };

describe('traditional cultures converted from Stellarium', () => {
  const keys = readdirSync(new URL('data/source/stellarium/', root)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  it.each(keys)('%s keeps every star of every figure and every original name', (key) => {
    const src = (read(`data/source/stellarium/${key}.json`) as Source).constellations.filter((c) => c.lines?.length);
    const out = (read(`public/cultures/${key}.json`) as Built).constellations;
    expect(out.length).toBe(src.length);
    src.forEach((c, i) => {
      expect(`${c.id} ${out[i].lines.flat().length}`).toBe(`${c.id} ${c.lines!.flat().filter(Number.isInteger).length}`);
      const said = c.common_name?.pronounce;
      if (said && said !== out[i].name) expect(out[i].native ?? '').toContain(said);
    });
  });
});
