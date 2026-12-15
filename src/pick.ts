/**
 * Whether the star under a resting mouse needs looking up again. `view` lists everything the answer depends on
 * (pointer, camera position and direction, field of view, screen size); while none of it moves, neither does the answer.
 */
export function hoverChanged(last: readonly number[] | null, view: readonly number[]): boolean {
  if (!last || last.length !== view.length) return true;
  for (let i = 0; i < view.length; i++) if (last[i] !== view[i]) return true;
  return false;
}
