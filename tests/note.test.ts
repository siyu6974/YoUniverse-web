import { describe, expect, it } from 'vitest';
import { placeNote } from '../src/note';

const view = { w: 390, h: 760, top: 44, bottom: 90 };
describe('the words beside what was tapped', () => {
  it('go to the right, or to the left near that side of the screen', () => {
    expect(placeNote({ x: 100, y: 300, gap: 18 }, 140, 60, view)).toEqual({ x: 118, y: 270, side: 'right' });
    expect(placeNote({ x: 330, y: 300, gap: 18 }, 140, 60, view)).toEqual({ x: 172, y: 270, side: 'left' });
  });
  it('go below something wide, above it when there is no room, and to the foot of the sky when it fills the screen', () => {
    expect(placeNote({ x: 195, y: 300, gap: 120 }, 140, 60, view)).toEqual({ x: 125, y: 420, side: 'middle' });
    expect(placeNote({ x: 195, y: 560, gap: 120 }, 140, 60, view)).toEqual({ x: 125, y: 380, side: 'middle' });
    expect(placeNote({ x: 195, y: 380, gap: 400 }, 140, 60, view)).toEqual({ x: 125, y: 610, side: 'middle' });
  });
  it('rest at the foot of the sky when it is out of view', () => {
    for (const at of [null, { x: -60, y: 300, gap: 18 }, { x: 100, y: 900, gap: 18 }]) expect(placeNote(at, 140, 60, view)).toEqual({ x: 125, y: 610, side: 'middle' });
  });
  it('stay on screen wherever the anchor is', () => {
    for (const over of [false, true]) for (const gap of [0, 18, 90]) for (let x = 0; x <= 390; x += 10) for (let y = 0; y <= 760; y += 10) {
      const n = placeNote({ x, y, gap, over }, 200, 70, view);
      expect(n.x >= 12 && n.x + 200 <= 378 && n.y >= 44 && n.y + 70 <= 670, `${x} ${y} ${gap} ${over} ${JSON.stringify(n)}`).toBe(true);
    }
  });
});
