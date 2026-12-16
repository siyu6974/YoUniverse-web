import { describe, expect, it } from 'vitest';
import { shiftAt, stepVelocity } from '../src/flight';
import { len, type Vec3 } from '../src/math';

const fly = (vel: Vec3, target: Vec3, top: number, seconds: number, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) vel = stepVelocity(vel, target, top, dt);
  return vel;
};

describe('flying', () => {
  it('speeds up to the set speed and never past it', () => {
    expect(len(fly([0, 0, 0], [100, 0, 0], 100, 0.2))).toBeLessThan(30);
    const fast = len(fly([0, 0, 0], [100, 0, 0], 100, 4));
    expect(fast).toBeGreaterThan(98);
    expect(fast).toBeLessThanOrEqual(100);
  });

  it('slows down after letting go, and then truly stops', () => {
    const coasting = len(fly([100, 0, 0], [0, 0, 0], 100, 0.8));
    expect(coasting).toBeGreaterThan(30);
    expect(coasting).toBeLessThan(45);
    expect(fly([100, 0, 0], [0, 0, 0], 100, 5)).toEqual([0, 0, 0]);
  });

  it('feels the same on a slow screen', () => {
    expect(len(fly([0, 0, 0], [10, 0, 0], 10, 1, 1 / 20))).toBeCloseTo(len(fly([0, 0, 0], [10, 0, 0], 10, 1, 1 / 100)), 0);
  });

  it('colours the sky more the faster it goes', () => {
    expect(shiftAt(0)).toBe(0);
    expect(shiftAt(1)).toBe(0);
    expect(shiftAt(100)).toBeGreaterThan(shiftAt(10));
    expect(shiftAt(1e9)).toBeLessThan(1);
  });
});
