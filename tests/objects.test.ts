import { describe, expect, it } from 'vitest';
import { dot, len, normalize } from '../src/math';
import { OBJECTS, searchObjects } from '../src/objects';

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
});
