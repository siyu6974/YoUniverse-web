/** Nebulae and galaxies: where they are, how large, and what they are. Positions, distances and sizes are rounded published values. */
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
  /** How strongly it glows, and the seed its invented shape grows from. */
  power: number; seed: number;
  /** Colour near the middle and further out. */
  inner: Vec3; outer: Vec3;
  /** The way a ring or galaxy faces, or the long side of a cloud; and how many times longer than wide that cloud is. */
  axis: Vec3; long: number;
  /** What sets it apart from others of its kind, 0 to 1: the hole in a cloud, the inner shells of a ring, how whole a burst star's shell still is. */
  trait: number;
}

const D = Math.PI / 180;
const toward = (ra: number, dec: number): Vec3 => [Math.cos(dec * D) * Math.cos(ra * D), Math.cos(dec * D) * Math.sin(ra * D), Math.sin(dec * D)];
/** Direction on the sky at `angle` degrees from north through east, seen from Earth looking at `u`. */
function along(u: Vec3, angle: number): Vec3 {
  const east = normalize(cross([0, 0, 1], u)), north = cross(u, east);
  return add(scale(north, Math.cos(angle * D)), scale(east, Math.sin(angle * D)));
}

const RED: Vec3 = [1, 0.28, 0.34], PINK: Vec3 = [1, 0.62, 0.68], WHITE: Vec3 = [0.8, 0.82, 0.88], TEAL: Vec3 = [0.25, 0.85, 0.8], BLUE: Vec3 = [0.35, 0.55, 1], GOLD: Vec3 = [1, 0.72, 0.4], CYAN: Vec3 = [0.25, 0.75, 0.9];
const COLOURS: Record<Kind, [Vec3, Vec3]> = { cloud: [WHITE, RED], shell: [TEAL, RED], threads: [CYAN, RED], haze: [BLUE, BLUE], galaxy: [[1, 0.85, 0.65], [0.6, 0.7, 1]] };

type Extra = { inner?: Vec3; outer?: Vec3; tilt?: number; angle?: number; long?: number; trait?: number; age?: number };
let seeds = 2;
function object(kind: Kind, name: string, also: string, ra: number, dec: number, dist: number, across: number, r: number, power: number, what: string, x: Extra = {}): SkyObject {
  const u = toward(ra, dec), side = along(u, x.angle ?? 0);
  // Rings were named for facing Earth. A galaxy leans away from that by `tilt` degrees around its long side.
  const axis = kind === 'cloud' || kind === 'haze' ? side : normalize(add(scale(u, Math.cos((x.tilt ?? 0) * D)), scale(cross(u, side), Math.sin((x.tilt ?? 0) * D))));
  return { name, also, kind, dist, across, r, age: x.age ?? Infinity, pos: scale(u, dist), what, power, seed: (seeds += 4), inner: x.inner ?? COLOURS[kind][0], outer: x.outer ?? COLOURS[kind][1], axis, long: x.long ?? 1, trait: x.trait ?? 0 };
}

const NURSERY = 'A cloud of gas where stars are being born, lit by the hottest of them.';
const DYING = 'Gas blown off by a dying star, glowing around the white dwarf that is left.';

export const OBJECTS: SkyObject[] = [
  object('cloud', 'Orion Nebula', 'M42 NGC1976', 83.82, -5.39, 1344, 25, 20, 1.5, 'The nearest large cloud where stars are being born. From a dark place on Earth you can see it without a telescope.'),
  object('cloud', 'Flame Nebula', 'NGC2024', 85.48, -1.85, 1350, 12, 9, 0.8, NURSERY, { inner: GOLD, outer: [1, 0.45, 0.25] }),
  object('cloud', 'North America Nebula', 'NGC7000', 314.82, 44.53, 2590, 90, 60, 0.6, 'Named for its outline seen from Earth. The outline is gone as soon as you fly around it.'),
  object('cloud', 'California Nebula', 'NGC1499', 60.83, 36.42, 1300, 45, 36, 1.6, 'A long cloud of hydrogen lit by the hot star Xi Persei.', { inner: PINK, long: 2.4, angle: 125 }),
  object('cloud', 'Rosette Nebula', 'NGC2237 NGC2244', 98.44, 5, 5200, 130, 80, 1.6, 'The young stars in the middle have blown a hole in the cloud they came from.', { inner: PINK, trait: 0.42 }),
  object('cloud', 'Lagoon Nebula', 'M8 NGC6523', 270.9, -24.39, 4100, 110, 62, 1.1, NURSERY, { inner: PINK, long: 1.6, angle: 95 }),
  object('cloud', 'Trifid Nebula', 'M20 NGC6514', 270.6, -23.03, 4100, 42, 25, 1, 'Split by lanes of dust, with a blue edge where dust mirrors starlight.', { outer: [0.75, 0.4, 0.75] }),
  object('cloud', 'Eagle Nebula', 'M16 NGC6611', 274.69, -13.79, 5700, 120, 75, 0.9, 'Home of the Pillars of Creation, columns of gas where stars are forming.', { inner: TEAL, outer: [1, 0.5, 0.35] }),
  object('cloud', 'Omega Nebula', 'M17 NGC6618 Swan', 275.11, -16.18, 5500, 22, 20, 1.2, NURSERY, { inner: PINK }),
  object('cloud', 'Carina Nebula', 'NGC3372', 161.29, -59.87, 8500, 300, 190, 1.2, 'One of the largest star-forming clouds known, around the giant star Eta Carinae.', { inner: GOLD }),
  object('cloud', 'Heart Nebula', 'IC1805', 38.34, 61.44, 7000, 300, 175, 0.9, NURSERY, { trait: 0.3 }),
  object('cloud', 'Soul Nebula', 'IC1848 Westerhout5', 43.85, 60.41, 7500, 300, 175, 0.8, NURSERY, { inner: TEAL }),
  object('cloud', 'Cone Nebula', 'NGC2264 Christmas Tree', 100.31, 9.35, 2700, 16, 12, 0.7, NURSERY, { inner: BLUE }),
  object('threads', 'Veil Nebula', 'NGC6960 NGC6992 Cygnus Loop', 311.41, 30.71, 2400, 130, 65, 0.8, 'What is left of a star that exploded thousands of years ago, still spreading.', { age: 10_000 }),
  object('threads', 'Crab Nebula', 'M1 NGC1952', 83.63, 22.02, 6500, 11, 7, 1.6, 'The remains of a star whose explosion people saw in the year 1054.', { inner: BLUE, outer: [1, 0.5, 0.3], trait: 1, age: 970 }),
  object('threads', 'Vela Supernova Remnant', 'Vela', 128.84, -45.18, 936, 130, 66, 0.5, 'What is left of a star that exploded in the sky of the Stone Age.', { age: 11_000 }),
  object('shell', 'Helix Nebula', 'NGC7293', 337.41, -20.84, 650, 5.7, 4.4, 0.9, DYING, { outer: [1, 0.4, 0.3], trait: 0.2, age: 10_600 }),
  object('shell', 'Ring Nebula', 'M57 NGC6720', 283.4, 33.03, 2570, 1, 0.95, 1.1, DYING, { inner: [0.3, 0.7, 0.85], outer: [1, 0.55, 0.3], age: 7000 }),
  object('shell', 'Dumbbell Nebula', 'M27 NGC6853', 299.9, 22.72, 1270, 2.9, 2.4, 0.8, DYING, { tilt: 80, angle: 30, inner: [0.35, 0.85, 0.65], trait: 0.3, age: 10_000 }),
  object('shell', "Cat's Eye Nebula", 'NGC6543', 269.64, 66.63, 3300, 0.4, 0.36, 1.1, DYING, { tilt: 35, inner: [0.3, 0.9, 0.75], outer: [0.95, 0.55, 0.35], trait: 1, age: 1000 }),
  // Published as 444 light-years away; the star catalogue this app draws has the cluster nearer, and the haze belongs among its stars.
  object('haze', 'Pleiades haze', 'M45 Merope', 56.75, 24.12, 368, 13, 9, 0.8, 'Dust that happens to drift past the Pleiades and mirrors their blue light.'),
  object('haze', 'Iris Nebula', 'NGC7023', 315.4, 68.17, 1300, 6, 4.5, 2.2, 'Dust mirroring the light of one hot young star.'),
  object('haze', 'Witch Head Nebula', 'IC2118', 75.5, -7.9, 1000, 50, 26, 1.6, 'Dust mirroring the light of Rigel.', { long: 2.6, angle: 10 }),
  object('haze', 'Rho Ophiuchi cloud', 'IC4604', 247.03, -24.54, 460, 50, 26, 0.8, 'One of the nearest places where stars are being born, with dust of many colours.', { outer: GOLD }),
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

/** Whether a tap `px` away from a star is for the star, when it may also be for the glow of an object. */
export const starWins = (px: number, magnitude: number, onObject: boolean) => !onObject || px < 8 || magnitude < 3;
