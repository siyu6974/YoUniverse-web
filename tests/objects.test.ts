import { describe, expect, it } from 'vitest';
import { dot, len, normalize } from '../src/math';
import { existsAt, lookingFov, OBJECTS, rightThere, searchObjects, starWins, viewingDistance, visibleRadius } from '../src/objects';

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

  it('face the right way: rings towards Earth, Andromeda nearly edge on', () => {
    const facing = (name: string) => { const o = OBJECTS.find((x) => x.name === name)!; expect(len(o.axis)).toBeCloseTo(1, 6); return Math.abs(dot(o.axis, normalize(o.pos))); };
    expect(facing('Ring Nebula')).toBeCloseTo(1, 6);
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
    for (const o of OBJECTS) { expect(o.across / (2 * o.r), o.name).toBeGreaterThan(0.5); expect(o.across / (2 * o.r), o.name).toBeLessThan(1.3); }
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

  it('take a tap on their glow unless the finger is on a star or near a bright one', () => {
    expect(starWins(20, 9, false)).toBe(true);
    expect(starWins(20, 9, true)).toBe(false);
    expect(starWins(5, 9, true)).toBe(true);
    expect(starWins(20, 1, true)).toBe(true);
  });

  it('are absent before the star that made them died', () => {
    const crab = OBJECTS.find((o) => o.name === 'Crab Nebula')!, orion = OBJECTS.find((o) => o.name === 'Orion Nebula')!;
    expect(existsAt(crab, 0)).toBe(true);
    expect(existsAt(crab, -5000)).toBe(false);
    expect(existsAt(orion, -50_000)).toBe(true);
  });
});
