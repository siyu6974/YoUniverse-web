import { describe, expect, it } from 'vitest';
import { forHolding } from '../src/hold';

describe('buttons that are held down', () => {
  it('keep a long press from selecting text or opening a menu', () => {
    const el = new EventTarget();
    forHolding(el);
    for (const type of ['touchstart', 'contextmenu', 'selectstart']) {
      const e = new Event(type, { cancelable: true });
      el.dispatchEvent(e);
      expect(e.defaultPrevented, type).toBe(true);
    }
  });
});
