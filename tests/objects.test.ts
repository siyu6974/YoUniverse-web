import { describe, expect, it } from 'vitest';
// @ts-expect-error a plain script
import { SHAPES } from '../scripts/nebula-shapes.mjs';
import { dot, len, normalize } from '../src/math';
import { existsAt, lookingFov, objectAt, OBJECTS, rightThere, searchObjects, starWins, viewingDistance, visibleRadius } from '../src/objects';

const names = (q: string) => searchObjects(q).map((o) => o.name);

describe('nebulae and galaxies', () => {
  it('are found by name and by whole catalogue number', () => {
    expect(names('orion neb')).toEqual(['Orion Nebula']);
    expect(names('M 42')).toEqual(['Orion Nebula']);
    expect(names('messier 31')).toEqual(['Andromeda Galaxy']);
    expect(names('ngc 7000')).toEqual(['North America Nebula']);
    expect(names('M3')).toEqual([]);
    expect(names('o')).toEqual([]);
  });

  it('sit where they are seen from Earth', () => {
    const orion = OBJECTS.find((o) => o.name === 'Orion Nebula')!;
    expect(len(orion.pos)).toBeCloseTo(1344, 3);
    expect((Math.asin(orion.pos[2] / 1344) * 180) / Math.PI).toBeCloseTo(-5.39, 3);
    expect(new Set(OBJECTS.map((o) => o.name)).size).toBe(OBJECTS.length);
  });

  it('each have a drawn shape, in the order of the tiles in the picture', () => {
    expect(OBJECTS.filter((o) => o.kind !== 'galaxy').map((o) => o.name)).toEqual(Object.keys(SHAPES));
  });

  it('have the structure seen from Earth: west is right, north is up', () => {
    const shapes = SHAPES as Record<string, (x: number, y: number) => { rgb: number[]; dust: number }>;
    /** Mean glow in a small square. */
    const glow = (name: string, x: number, y: number, half = 0.05) => { let sum = 0; for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) sum += shapes[name](x + (i / 4) * half, y + (j / 4) * half).rgb.reduce((a, b) => a + b); return sum / 81; };
    // The Veil is broken: Eastern Veil, Pickering's Triangle and Western Veil, with dark sky between.
    for (const [x, y] of [[-0.7, 0.44], [0.3, 0.45], [0.645, 0.0]]) for (const [gx, gy] of [[-0.35, 0.2], [0.5, 0.2], [0.0, -0.1], [-0.6, -0.4]]) expect(glow('Veil Nebula', x, y)).toBeGreaterThan(3 * glow('Veil Nebula', gx, gy));
    // Orion's light comes from the Trapezium; the dark bay cuts in from the north-east.
    expect(glow('Orion Nebula', 0, 0, 0.02)).toBeGreaterThan(3 * glow('Orion Nebula', -0.16, 0.08, 0.02));
    // Not mirrored: the Cat's Eye points to the upper left, the Dumbbell's ears to the right and up, the Crab's notch is in the east.
    expect(glow("Cat's Eye Nebula", -0.19, 0.5, 0.03)).toBeGreaterThan(2 * glow("Cat's Eye Nebula", 0.19, 0.5, 0.03));
    expect(glow('Dumbbell Nebula', 0.5, 0.25)).toBeGreaterThan(3 * glow('Dumbbell Nebula', 0.5, -0.32));
    expect(glow('Crab Nebula', -0.3, -0.35)).toBeGreaterThan(2 * glow('Crab Nebula', -0.5, -0.08));
    // The Rosette is hollow, and the gulf parts North America from the Pelican.
    expect(glow('Rosette Nebula', 0.36, 0)).toBeGreaterThan(2 * glow('Rosette Nebula', 0, 0));
    expect(glow('North America Nebula', -0.3, 0.2)).toBeGreaterThan(4 * glow('North America Nebula', 0, -0.35));
  });

  it('face the right way: Andromeda nearly edge on, north in a nebula towards the pole', () => {
    const facing = (name: string) => { const o = OBJECTS.find((x) => x.name === name)!; expect(len(o.axis)).toBeCloseTo(1, 6); return Math.abs(dot(o.axis, normalize(o.pos))); };
    for (const o of OBJECTS) { expect(dot(o.away, o.north), o.name).toBeCloseTo(0, 6); expect(o.north[2], o.name).toBeGreaterThan(0); }
    expect(facing('Andromeda Galaxy')).toBeCloseTo(Math.cos((77 * Math.PI) / 180), 6);
  });

  it('match the start of words only, and step ahead of stars only when clearly meant', () => {
    expect(names('al')).toEqual([]);
    expect(names('rho')).toEqual(['Rho Ophiuchi cloud']);
    expect(names("cat's eye")).toEqual(["Cat's Eye Nebula"]);
    expect(names('nebula').length).toBeGreaterThan(10);
    expect(rightThere('rho')).toBe(false);
    expect(rightThere('m31')).toBe(true);
    expect(rightThere('orion neb')).toBe(true);
  });

  it('show published widths, not the size they are drawn at', () => {
    const across = (name: string) => OBJECTS.find((o) => o.name === name)!.across;
    expect(across('Andromeda Galaxy')).toBe(152_000);
    expect(across('Veil Nebula')).toBe(130);
    for (const o of OBJECTS) { expect(o.across / (2 * o.r), o.name).toBeGreaterThan(0.3); expect(o.across / (2 * o.r), o.name).toBeLessThan(1.3); }
  });

  it('are wholly in view where a flight to them ends, on any screen', () => {
    const half = Math.tan((60 * Math.PI) / 360);
    for (const o of OBJECTS) for (const aspect of [0.46, 1, 2]) {
      const d = viewingDistance(o, 60, aspect), narrow = half * Math.min(1, aspect);
      expect(Math.tan(Math.asin(visibleRadius(o) / d)), o.name).toBeLessThan(narrow);
      expect(d).toBeGreaterThan(o.r);
    }
  });

  it('are zoomed in on only when small', () => {
    const andromeda = OBJECTS.find((o) => o.name === 'Andromeda Galaxy')!, ring = OBJECTS.find((o) => o.name === 'Ring Nebula')!;
    expect(lookingFov(andromeda, andromeda.dist, 60)).toBeGreaterThan(5);
    expect(lookingFov(andromeda, andromeda.dist, 60)).toBeLessThan(20);
    expect(lookingFov(ring, ring.dist, 60)).toBe(4);
    expect(lookingFov(ring, 2, 60)).toBe(60);
  });

  it('take a tap on their glow unless the finger is on a star that stands out', () => {
    expect(starWins(20, 9, 6.5, null)).toBe(true);
    expect(starWins(20, 4, 6.5, 40)).toBe(false);
    expect(starWins(5, 4, 6.5, 40)).toBe(true);
    expect(starWins(12, 1, 6.5, 40)).toBe(true);
    // One of the countless faint stars that happens to be there does not take it, unless it is hit exactly.
    expect(starWins(5, 6.4, 6.5, 40)).toBe(false);
    expect(starWins(2, 6.4, 6.5, 40)).toBe(true);
    // From inside, where the object is all around, stars stay easy to hit with a finger.
    expect(starWins(24, 4.5, 6.5, Infinity)).toBe(true);
    expect(starWins(7, 6.4, 6.5, Infinity)).toBe(true);
    expect(starWins(15, 6.4, 6.5, Infinity)).toBe(false);
    expect(starWins(2, 6.4, 6.5, 0)).toBe(false); // the middle of the object was hit even better
  });

  it('are found under the finger however small, and from inside', () => {
    const [orion, flame, lagoon, trifid] = ['Orion Nebula', 'Flame Nebula', 'Lagoon Nebula', 'Trifid Nebula'].map((n) => OBJECTS.find((o) => o.name === n)!);
    const at = (...under: Parameters<typeof objectAt>[0]) => objectAt(under, 14, 300)?.name;
    expect(at({ o: orion, px: 5, size: 7 })).toBe('Orion Nebula'); // from Earth
    expect(at({ o: orion, px: 30, size: 7 })).toBeUndefined();
    expect(at({ o: orion, px: 5, size: 0.5 })).toBeUndefined(); // too small to be seen
    expect(at({ o: lagoon, px: 1, size: 7 }, { o: trifid, px: 13, size: 3 })).toBe('Lagoon Nebula'); // the one aimed at
    expect(at({ o: orion, px: 100, size: 290 }, { o: flame, px: 5, size: 20 })).toBe('Flame Nebula'); // the small one in front of the large
    expect(at({ o: orion, px: 400, size: null })).toBe('Orion Nebula'); // all around the visitor
    expect(at({ o: orion, px: 400, size: null }, { o: flame, px: 5, size: 20 })).toBe('Flame Nebula');
  });

  it('are absent before the star that made them died', () => {
    const crab = OBJECTS.find((o) => o.name === 'Crab Nebula')!, orion = OBJECTS.find((o) => o.name === 'Orion Nebula')!;
    expect(existsAt(crab, 0)).toBe(true);
    expect(existsAt(crab, -5000)).toBe(false);
    expect(existsAt(orion, -50_000)).toBe(true);
  });
});
