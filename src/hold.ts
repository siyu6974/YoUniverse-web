/** Makes something to press and hold: a long press on it is not for selecting text, which iPhones do even on a button. */
export function forHolding(el: EventTarget) {
  // Not passive, or the browser would ignore it. Pointer events still arrive.
  for (const type of ['touchstart', 'contextmenu', 'selectstart']) el.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}
