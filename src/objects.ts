/** Nebulae and galaxies: where they are, how large, and what they are. Positions, distances and sizes are rounded published values;
 * a position is the middle of the shape drawn for it in scripts/nebula-shapes.mjs, which goes by the name given here. */
import { add, cross, normalize, scale, type Vec3 } from './math';

export type Kind = 'cloud' | 'shell' | 'threads' | 'haze' | 'galaxy';

export interface SkyObject {
  name: string;
  /** Catalogue numbers people search by. */
  also: string;
  kind: Kind;
  /** Distance from the Sun, published width, and the radius it is drawn with, which takes in faint outskirts; in light-years. */
  dist: number; across: number; r: number;
  /** Years since its star burst or shed its shell; endless for the rest. */
  age: number;
  pos: Vec3;
  what: string;
  /** How strongly it glows, and the seed its invented detail grows from. */
  power: number; seed: number;
  /** A nebula is turned as Earth sees it: the direction away from Earth, and north across it. */
  away: Vec3; north: Vec3;
  /** The colour of a galaxy near the middle and further out, and the way its disc faces. */
  inner: Vec3; outer: Vec3; axis: Vec3;
}

const D = Math.PI / 180;
const toward = (ra: number, dec: number): Vec3 => [Math.cos(dec * D) * Math.cos(ra * D), Math.cos(dec * D) * Math.sin(ra * D), Math.sin(dec * D)];
/** Direction on the sky at `angle` degrees from north through east, seen from Earth looking at `u`. */
function along(u: Vec3, angle: number): Vec3 {
  const east = normalize(cross([0, 0, 1], u)), north = cross(u, east);
  return add(scale(north, Math.cos(angle * D)), scale(east, Math.sin(angle * D)));
}

type Extra = { inner?: Vec3; tilt?: number; angle?: number; age?: number };
let seeds = 2;
function object(kind: Kind, name: string, also: string, ra: number, dec: number, dist: number, across: number, r: number, power: number, what: string, x: Extra = {}): SkyObject {
  const away = toward(ra, dec), side = along(away, x.angle ?? 0), tilt = (x.tilt ?? 0) * D;
  // A galaxy leans away from facing Earth by `tilt` degrees around its long side.
  const axis = normalize(add(scale(away, Math.cos(tilt)), scale(cross(away, side), Math.sin(tilt))));
  return { name, also, kind, dist, across, r, age: x.age ?? Infinity, pos: scale(away, dist), what, power, seed: (seeds += 4), away, north: along(away, 0), inner: x.inner ?? [1, 0.85, 0.65], outer: [0.6, 0.7, 1], axis };
}

const NURSERY = 'A cloud of gas where stars are being born, lit by the hottest of them.';
const DYING = 'Gas blown off by a dying star, glowing around the white dwarf that is left.';

export const OBJECTS: SkyObject[] = [
  object('cloud', 'Orion Nebula', 'M42 NGC1976', 83.82, -5.39, 1344, 25, 20, 1.5, 'The nearest large cloud where stars are being born. From a dark place on Earth you can see it without a telescope.'),
  object('cloud', 'Flame Nebula', 'NGC2024', 85.48, -1.85, 1350, 12, 9, 1.2, NURSERY),
  object('cloud', 'North America Nebula', 'NGC7000 IC5070 Pelican', 314, 44.4, 2590, 90, 88, 0.8, 'Named for its outline seen from Earth, with the Pelican beside it across a gulf of dark dust. The outline is gone as soon as you fly around it.'),
  object('cloud', 'California Nebula', 'NGC1499', 60.83, 36.42, 1300, 55, 50, 0.9, 'A long cloud of hydrogen lit by the hot star Xi Persei.'),
  object('cloud', 'Rosette Nebula', 'NGC2237 NGC2244', 97.98, 4.95, 5200, 130, 80, 1, 'The young stars in the middle have blown a hole in the cloud they came from.'),
  object('cloud', 'Lagoon Nebula', 'M8 NGC6523', 270.9, -24.39, 4100, 110, 62, 1.1, NURSERY),
  object('cloud', 'Trifid Nebula', 'M20 NGC6514', 270.62, -22.95, 4100, 42, 25, 1, 'Split by lanes of dust, with a blue edge where dust mirrors starlight.'),
  object('cloud', 'Eagle Nebula', 'M16 NGC6611', 274.69, -13.79, 5700, 120, 75, 0.9, 'Home of the Pillars of Creation, columns of gas where stars are forming.'),
  object('cloud', 'Omega Nebula', 'M17 NGC6618 Swan', 275.15, -16.17, 5500, 22, 20, 1.2, NURSERY),
  object('cloud', 'Carina Nebula', 'NGC3372', 161, -59.75, 8500, 300, 247, 1.2, 'One of the largest star-forming clouds known, around the giant star Eta Carinae.'),
  object('cloud', 'Heart Nebula', 'IC1805', 38.34, 61.44, 7000, 300, 175, 0.9, NURSERY),
  object('cloud', 'Soul Nebula', 'IC1848 Westerhout5', 43.4, 60.41, 7500, 300, 175, 0.8, NURSERY),
  object('cloud', 'Cone Nebula', 'NGC2264 Christmas Tree', 100.25, 9.6, 2700, 16, 23.6, 0.7, NURSERY),
  object('threads', 'Veil Nebula', 'NGC6960 NGC6992 Cygnus Loop', 312.75, 30.8, 2400, 130, 75, 1.3, 'What is left of a star that exploded thousands of years ago, still spreading.', { age: 10_000 }),
  object('threads', 'Crab Nebula', 'M1 NGC1952', 83.63, 22.02, 6500, 11, 7, 1.6, 'The remains of a star whose explosion people saw in the year 1054.', { age: 970 }),
  object('threads', 'Vela Supernova Remnant', 'Vela', 128.84, -45.18, 936, 130, 66, 0.8, 'What is left of a star that exploded in the sky of the Stone Age.', { age: 11_000 }),
  object('shell', 'Helix Nebula', 'NGC7293', 337.41, -20.84, 650, 5.7, 2.7, 0.7, DYING, { age: 10_600 }),
  object('shell', 'Ring Nebula', 'M57 NGC6720', 283.396, 33.03, 2570, 1, 0.95, 1.1, DYING, { age: 7000 }),
  object('shell', 'Dumbbell Nebula', 'M27 NGC6853', 299.9, 22.72, 1270, 2.9, 2.1, 0.8, DYING, { age: 10_000 }),
  object('shell', "Cat's Eye Nebula", 'NGC6543', 269.64, 66.633, 3300, 0.4, 0.36, 1.1, DYING, { age: 1000 }),
  // Published as 444 light-years away; the star catalogue this app draws has the cluster nearer, and the haze belongs among its stars.
  object('haze', 'Pleiades haze', 'M45 Merope', 56.75, 24.12, 368, 13, 9, 0.8, 'Dust that happens to drift past the Pleiades and mirrors their blue light.'),
  object('haze', 'Iris Nebula', 'NGC7023', 315.4, 68.17, 1300, 6, 4.5, 1, 'Dust mirroring the light of one hot young star.'),
  object('haze', 'Witch Head Nebula', 'IC2118', 76.1, -7.4, 1000, 50, 26, 1.6, 'Dust mirroring the light of Rigel.'),
  object('haze', 'Rho Ophiuchi cloud', 'IC4604', 247.03, -24.54, 460, 50, 26, 1, 'One of the nearest places where stars are being born, with dust of many colours.'),
  // Long side, and how far they lean from facing us.
  object('galaxy', 'Andromeda Galaxy', 'M31 NGC224', 10.68, 41.27, 2_450_000, 152_000, 76_000, 1, 'The nearest large galaxy, bigger than our own. Its light left when the first humans made stone tools.', { angle: 35, tilt: 77 }),
  object('galaxy', 'Triangulum Galaxy', 'M33 NGC598', 23.46, 30.66, 2_880_000, 60_000, 30_000, 1, 'A small spiral galaxy, neighbour of Andromeda.', { angle: 23, tilt: 54, inner: [0.9, 0.85, 0.8] }),
];

const plain = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** "M 42", "messier 42", "ngc7000" as "m42", "ngc7000"; anything else is null. */
const catalogueNumber = (q: string) => /^(m|messier|ngc|ic) ?(\d+)$/.exec(plain(q))?.slice(1).join('').replace('messier', 'm') ?? null;

/** Objects with a word that starts with what was typed, or with exactly that catalogue number: "M3" must not find M31 and M33. */
export function searchObjects(query: string): SkyObject[] {
  const number = catalogueNumber(query), q = plain(query);
  if (number) return OBJECTS.filter((o) => o.also.toLowerCase().split(' ').includes(number));
  return q.length < 2 ? [] : OBJECTS.filter((o) => ` ${plain(o.name)} ${plain(o.also)}`.includes(` ${q}`));
}

/** Whether the search is clearly for an object rather than the start of some star's name. */
export const rightThere = (query: string) => catalogueNumber(query) !== null || plain(query).length >= 4;

/** Whether it is there `years` from now. */
export const existsAt = (o: SkyObject, years: number) => years > -o.age;

/** The part of the drawn radius that is bright enough to see: a burst star is brightest near its edge, the others fade out. */
export const visibleRadius = (o: SkyObject) => o.r * (o.kind === 'threads' ? 0.9 : 0.7);

/** How far from the middle to stop so that all of it shows, with some sky around it. `fov` is the height of the view in degrees. */
export function viewingDistance(o: SkyObject, fov: number, aspect: number): number {
  const half = Math.atan(Math.tan((fov * D) / 2) * Math.min(1, aspect) * 0.8);
  return Math.max(o.r * 1.5, visibleRadius(o) / Math.sin(half));
}

/** The view, in degrees of height, in which it takes up about a quarter of the screen: never wider than the present one, nor closer than the app can zoom. */
export const lookingFov = (o: SkyObject, distance: number, fov: number) => Math.min(fov, Math.max(4, (2 * Math.atan(visibleRadius(o) / distance / 0.25)) / D));

/** Smaller than this on screen, in pixels from middle to edge, an object cannot be made out. */
const SEEN = 2;

/**
 * The object a tap is for. Each comes with how far from its middle the tap was and its size on screen, in pixels, or null for a
 * size when the visitor is inside it. Small ones can be hit within `reach`; of large ones only the middle `most` counts.
 * The one hit nearest to its middle for its size wins, and the one all around the visitor takes what is left.
 */
export function objectAt(under: { o: SkyObject; px: number; size: number | null }[], reach: number, most: number): SkyObject | undefined {
  const aim = ({ px, size }: { px: number; size: number | null }) => px / Math.min(most, Math.max(reach, size!));
  return under.filter((u) => u.size !== null && u.size >= SEEN && aim(u) < 1).sort((a, b) => aim(a) - aim(b))[0]?.o
    ?? under.filter((u) => u.size === null).sort((a, b) => a.o.r - b.o.r)[0]?.o;
}

/**
 * Whether a tap `px` away from a star is for the star, when it may also be for an object whose middle is `objectPx` away (null for none, endless when
 * the visitor is inside it).
 * `limit` is the magnitude of the faintest stars on show: faint ones are everywhere, and must be hit better than the object.
 */
export const starWins = (px: number, magnitude: number, limit: number, objectPx: number | null) =>
  objectPx === null || (objectPx === Infinity && (px < 8 || magnitude < limit - 1.5)) || (px < 3 && px < objectPx) || (px < 8 && magnitude < limit - 1.5) || (px < 16 && magnitude < 3);
