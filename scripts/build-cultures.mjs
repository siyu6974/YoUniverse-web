// Converts Stellarium sky culture index files (CC BY-SA or GPL v2.0, as noted for each) and the hand-written cultures in data/cultures/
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
// Three stars the figures use that the catalogue holds without their Hipparcos number, matched by position and brightness.
for (const [hip, id] of [[55203, 118743 /* Xi UMa */], [78727, 119059 /* Xi Sco */], [115125, 119562 /* 94 Aqr B */]]) hipToId.set(hip, id);

// `up` is which way is up for a people who see the sky the other way round: south, for southern Australia. Near the equator either will do.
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
  { key: 'boorong', up: [0, 0, -1], name: 'Boorong (Australia)', author: 'John Morieson and Alex Cherney', license: 'CC BY-SA',
    description: 'The sky of the Boorong clan of Lake Tyrrell in north-western Victoria, as told to William Stanbridge and written down in 1857. The figures are John Morieson\'s reading of that record.' },
  { key: 'romanian', name: 'Romanian', author: 'Mircea Lite, Radu Lodina and Ovidiu Ignat, Baia Mare Planetarium; illustrations by Zamfir Somcutean', license: 'CC BY-SA',
    description: 'A village sky of carts, ploughs, shepherds and crosses, from Romanian folk beliefs about the stars collected by Ion Ottescu.' },
  { key: 'indian', name: 'Indian Vedic', author: 'Tanmoy Saha, Vishvas Vasuki and the sanskrit-coders community', license: 'CC BY-SA',
    description: 'The nakshatras, the groups of stars the moon passes on its monthly way around the sky: 27 in most traditions, 28 in the oldest texts.' },
  { key: 'hawaiian_starlines', name: 'Hawaiian star lines', author: 'Teachers and students of Kamehameha Schools Kapalama; artwork by Kealoha Kaneakua', license: 'CC BY-SA',
    description: 'Four star lines that divide the sky for navigators, used to sail voyaging canoes without instruments. Nainoa Thompson developed them after learning from the master navigator Mau Piailug of Satawal, Micronesia.' },
  { key: 'sami', name: 'Sami', author: 'Jonas Persson', license: 'CC BY-SA',
    description: 'One great hunt across the northern sky: hunters on skis, a bow and a pack of dogs chase Sarva, the elk. Based on the work of Bo Lundmark and Johan Turi.' },
  { key: 'tukano', name: 'Tukano (Amazon)', author: 'Walmir Thomazi Cardoso', license: 'CC BY-SA',
    description: 'Constellations of a people of the Rio Negro in north-western Brazil. Their setting marks the rise of the river, fish runs and harvests through the year.' },
  { key: 'egyptian', name: 'Egyptian', author: 'Karrie Berglund, after Juan Antonio Belmonte', license: 'GNU GPL v2.0',
    description: 'Figures from the ceilings of ancient Egyptian tombs and temples, after Juan Antonio Belmonte\'s map of the Egyptian firmament.' },
  { key: 'korean', name: 'Korean', author: 'Jeong Tae-Min', license: 'GNU GPL v2.0',
    description: 'The sky of the Cheonsang Yeolcha Bunyajido, a star map carved in stone in 1395. It is close kin to the Chinese sky, with slightly different shapes.' },
  { key: 'navajo', name: 'Navajo', author: 'Karrie Berglund, after Don Childrey', license: 'GNU GPL v2.0',
    description: 'Constellations of the Navajo of the south-western United States, with the Revolving Male and Revolving Female circling the pole.' },
  { key: 'aztec', name: 'Aztec', author: 'Enrique Gómez Candelario; English by Rafael Rojas Segoviano', license: 'GNU GPL v2.0',
    description: 'The few Aztec constellations that survived the Spanish conquest, known from colonial manuscripts such as the Primeros Memoriales.' },
  { key: 'inuit', name: 'Inuit', author: 'Karrie Berglund, after John MacDonald; illustrations by Johan Meuris',
    license: 'Lines and texts: GNU GPL v2.0. Illustrations: Free Art License.',
    description: 'Constellations of the Inuit of Arctic Canada and Greenland, used to tell the time through the long winter night. From John MacDonald\'s The Arctic Sky.' },
];

const registry = [];

function writeCulture(c) {
  writeFileSync(new URL(`${c.id}.json`, outDir), JSON.stringify(c));
  registry.push({
    id: c.id, name: c.name, author: c.author, ...(c.origin === 'traditional' ? { license: c.license } : {}), origin: c.origin, vantage: c.vantage,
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
    // Some cultures give only the spoken form, written in Latin letters.
    const said = cn.pronounce && cn.pronounce !== out.name ? cn.pronounce : '';
    if (cn.native && cn.native !== out.name) out.native = said && said !== cn.native ? `${cn.native} (${said})` : cn.native;
    else if (said) out.native = said;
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
    vantage: { pos: [0, 0, 0], label: 'Sol (Earth)', ...(s.up ? { up: s.up } : {}) }, constellations,
  });
}

// Hand-written cultures (including the AI-generated ones, which must carry origin "ai").
const extraDir = new URL('data/cultures/', root);
if (existsSync(extraDir)) {
  for (const f of readdirSync(extraDir).filter((x) => x.endsWith('.json')).sort()) {
    const c = JSON.parse(readFileSync(new URL(f, extraDir), 'utf8'));
    // Ids from a million up are Gaia stars; scripts/check-culture.mjs looks those up.
    for (const con of c.constellations) for (const poly of con.lines) for (const id of poly) {
      if (!ids.has(id) && id < 1_000_000) throw new Error(`${f}: unknown star id ${id} in ${con.name}`);
    }
    writeCulture(c);
  }
}

writeFileSync(new URL('index.json', outDir), JSON.stringify(registry));
