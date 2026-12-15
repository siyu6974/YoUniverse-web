import { starName, type Catalog } from './catalog';

const GREEK: Record<string, string> = {
  alpha: 'alp', beta: 'bet', gamma: 'gam', delta: 'del', epsilon: 'eps', zeta: 'zet', theta: 'the', iota: 'iot', kappa: 'kap',
  lambda: 'lam', omicron: 'omi', sigma: 'sig', upsilon: 'ups', omega: 'ome',
};

const words = (s: string) => s.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean).map((w) => GREEK[w] ?? w);

export interface StarHit { index: number; label: string; }

/**
 * Finds stars by proper name ("Sirius"), by designation ("alpha Ori", "58 Ori") or by Hipparcos number ("HIP 27989").
 * Order: proper names that start with the query, designations it names exactly, proper names that contain it,
 * designations it starts.
 */
export function searchStars(cat: Catalog, query: string, limit = 8): StarHit[] {
  const q = words(query);
  if (!q.length) return [];
  const hit = (i: number): StarHit => ({ index: i, label: starName(cat, i) });
  const hip = q[0] === 'hip' ? Number(q[1]) : q.length === 1 && /^\d{3,}$/.test(q[0]) ? Number(q[0]) : NaN;
  if (Number.isInteger(hip)) {
    if (hip <= 0) return [];
    const i = cat.hips.indexOf(hip);
    return i >= 0 ? [hit(i)] : [];
  }
  const joined = q.join(' ');
  const starts: number[] = [], inside: number[] = [], exact: number[] = [], prefix: number[] = [];
  // A query word names a designation word when they are equal, or when it is the long form of a
  // constellation's three letters: "ceti" for "Cet", "orionis" for "Ori".
  const names = (w: string, x: string) => w === x || (x.length === 3 && w.length > 3 && w.startsWith(x));
  for (const key in cat.names) {
    const i = Number(key), [proper, bayer] = cat.names[i];
    const p = proper.toLowerCase();
    if (p && p.startsWith(joined)) starts.push(i);
    else if (p && joined.length >= 3 && p.includes(joined)) inside.push(i);
    else if (bayer) {
      const b = words(bayer);
      if (q.every((w) => b.some((x) => names(w, x)))) exact.push(i);
      else if (joined.length >= 2 && q.every((w) => b.some((x) => x.startsWith(w) || names(w, x)))) prefix.push(i);
    }
  }
  // The catalogue is sorted with the brightest named stars first, so index order is a fair ranking within a group.
  return [...starts, ...exact, ...inside, ...prefix].slice(0, limit).map(hit);
}
