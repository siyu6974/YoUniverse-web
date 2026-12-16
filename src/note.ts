/** Where to write about something in the sky, so that the words stay near it and on screen. All in CSS pixels. */
export interface Anchor { x: number; y: number; /** Room to leave around it. */ gap: number; /** The words take its place, as for a figure's name. */ over?: boolean }
export interface View { w: number; h: number; top: number; bottom: number }

/** The top left corner for a note of w by h: to the right of the anchor, else to its left, below it or above it. Without a place of its own it rests at the foot of the sky. */
export function placeNote(at: Anchor | null, w: number, h: number, v: View): { x: number; y: number; side: 'right' | 'left' | 'middle' } {
  const M = 12, low = v.h - v.bottom - h, across = (x: number) => Math.max(M, Math.min(v.w - M - w, x)), down = (y: number) => Math.max(v.top, Math.min(low, y));
  const foot = { x: across((v.w - w) / 2), y: low, side: 'middle' as const };
  if (!at || at.x < -at.gap || at.x > v.w + at.gap || at.y < -at.gap || at.y > v.h + at.gap) return foot;
  if (at.over) return { x: across(at.x - w / 2), y: down(at.y - h / 2), side: 'middle' };
  if (at.x + at.gap + w <= v.w - M && at.x + at.gap >= M) return { x: at.x + at.gap, y: down(at.y - h / 2), side: 'right' };
  if (at.x - at.gap - w >= M && at.x - at.gap <= v.w - M) return { x: at.x - at.gap - w, y: down(at.y - h / 2), side: 'left' };
  if (at.y + at.gap <= low) return { x: across(at.x - w / 2), y: Math.max(v.top, at.y + at.gap), side: 'middle' };
  if (at.y - at.gap - h >= v.top) return { x: across(at.x - w / 2), y: Math.min(low, at.y - at.gap - h), side: 'middle' };
  return foot;
}
