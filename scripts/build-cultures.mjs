// Converts Stellarium sky culture index files (CC BY-SA) and the hand-written cultures in data/cultures/
// into the YoUniverse culture format, and writes the registry the app uses to place beacons.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const outDir = new URL('public/cultures/', root);
mkdirSync(outDir, { recursive: true });

const meta = new Uint32Array(readFileSync(new URL('public/data/meta.bin', root)).buffer.slice(0));
const hipToId = new Map();
const ids = new Set();
for (let i = 0; i < meta.length / 2; i++) {
  ids.add(meta[i * 2]);
  if (meta[i * 2 + 1] > 0) hipToId.set(meta[i * 2 + 1], meta[i * 2]);
}

const STELLARIUM = [
  { key: 'western', name: 'Western', author: 'Stellarium team; illustrations by Johan Meuris',
    license: 'Lines and names: CC BY-SA. Illustrations: Free Art License.',
    description: 'The 88 constellations used by modern astronomers, rooted in ancient Greek astronomy with later additions.' },
  { key: 'chinese', name: 'Chinese', author: 'Karrie Berglund, Sun Shuwei and Stellarium contributors', license: 'CC BY-SA',
    description: 'Traditional Chinese star officials (xingguan), grouped into the Three Enclosures and Twenty-Eight Mansions.' },
  { key: 'bugis', name: 'Bugis (Indonesia)', author: 'Doina Bucur', license: 'CC BY-SA',
    description: 'Constellations of the Bugis people of Sulawesi, Indonesia, shaped by seafaring and farming.' },
  { key: 'mandar', name: 'Mandar (Indonesia)', author: 'Doina Bucur', license: 'CC BY-SA',
    description: 'Constellations of the Mandar sailors of Sulawesi, Indonesia, used to find the cardinal directions.' },
];

const registry = [];

function writeCulture(c) {
  writeFileSync(new URL(`${c.id}.json`, outDir), JSON.stringify(c));
  registry.push({
    id: c.id, name: c.name, author: c.author, origin: c.origin, vantage: c.vantage,
    count: c.constellations.length, file: `cultures/${c.id}.json`,
  });
  console.log(`culture ${c.id}: ${c.constellations.length} figures`);
}

for (const s of STELLARIUM) {
  const src = JSON.parse(readFileSync(new URL(`data/source/stellarium/${s.key}.json`, root), 'utf8'));
  const constellations = [];
  for (const con of src.constellations) {
    const lines = [];
    for (const poly of con.lines ?? []) {
      const pts = poly.filter((h) => Number.isInteger(h)).map((h) => hipToId.get(h)).filter((v) => v !== undefined);
      if (pts.length >= 2) lines.push(pts);
    }
    if (!lines.length) continue;
    const cn = con.common_name ?? {};
    const out = { id: con.id.replace(/^CON\s+/, '').replace(/\s+/g, '-'), name: cn.english || cn.native || con.id, lines };
    if (cn.native && cn.native !== out.name) out.native = cn.pronounce ? `${cn.native} (${cn.pronounce})` : cn.native;
    if (con.description) out.story = con.description;
    const img = con.image;
    if (img && img.anchors?.length >= 3 && img.anchors.every((a) => hipToId.has(a.hip))) {
      const file = img.file.split('/').pop();
      if (existsSync(new URL(`public/cultures/${s.key}/${file}`, root))) {
        out.artwork = {
          src: `cultures/${s.key}/${file}`,
          anchors: img.anchors.slice(0, 3).map((a) => ({ uv: [a.pos[0] / img.size[0], a.pos[1] / img.size[1]], star: hipToId.get(a.hip) })),
        };
      }
    }
    constellations.push(out);
  }
  writeCulture({
    format: 'youniverse-culture', v: 1, id: s.key, name: s.name, author: s.author, description: s.description,
    origin: 'traditional', license: s.license, source: 'https://github.com/Stellarium/stellarium-skycultures',
    vantage: { pos: [0, 0, 0], label: 'Sol (Earth)' }, constellations,
  });
}

// Hand-written cultures (including the AI-generated ones, which must carry origin "ai").
const extraDir = new URL('data/cultures/', root);
if (existsSync(extraDir)) {
  for (const f of readdirSync(extraDir).filter((x) => x.endsWith('.json')).sort()) {
    const c = JSON.parse(readFileSync(new URL(f, extraDir), 'utf8'));
    for (const con of c.constellations) for (const poly of con.lines) for (const id of poly) {
      if (!ids.has(id)) throw new Error(`${f}: unknown star id ${id} in ${con.name}`);
    }
    writeCulture(c);
  }
}

writeFileSync(new URL('index.json', outDir), JSON.stringify(registry));
