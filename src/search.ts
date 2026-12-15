import { starName, type Catalog } from './catalog';

const GREEK: Record<string, string> = {
  alpha: 'alp', beta: 'bet', gamma: 'gam', delta: 'del', epsilon: 'eps', zeta: 'zet', theta: 'the', iota: 'iot', kappa: 'kap',
  lambda: 'lam', omicron: 'omi', sigma: 'sig', upsilon: 'ups', omega: 'ome',
};

const words = (s: string) => s.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/[^a-z0-9]+/).filter(Boolean).map((w) => GREEK[w] ?? w);

export interface StarHit { index: number; label: string; }

/**
 * Finds stars by proper name ("Sirius"), by designation ("alpha Ori", "58 Ori") or by Hipparcos number ("HIP 27989").
 * Proper names that start with the query come first, then other proper names, then designations.
 */
export function searchStars(cat: Catalog, query: string, limit = 8): StarHit[] {
  const q = words(query);
  if (!q.length) return [];
  const hit = (i: number): StarHit => ({ index: i, label: starName(cat, i) });
  const hip = q[0] === 'hip' ? Number(q[1]) : q.length === 1 && /^\d{3,}$/.test(q[0]) ? Number(q[0]) : NaN;
  if (Number.isInteger(hip)) {
    const i = cat.hips.indexOf(hip);
    return i >= 0 ? [hit(i)] : [];
  }
  const joined = q.join(' ');
  const starts: number[] = [], inside: number[] = [], desig: number[] = [];
  for (const key in cat.names) {
    const i = Number(key), [proper, bayer] = cat.names[i];
    const p = proper.toLowerCase();
    if (p && p.startsWith(joined)) starts.push(i);
    else if (p && p.includes(joined)) inside.push(i);
    else if (bayer && joined.length >= 2) {
      // Every word of the query must start a word of the designation: "alp ori" and "58 ori" both find "58Alp Ori".
      const b = words(bayer);
      if (q.every((w) => b.some((x) => x.startsWith(w)))) desig.push(i);
    }
  }
  // The catalogue is sorted with the brightest named stars first, so index order is a fair ranking within a group.
  return [...starts, ...inside, ...desig].slice(0, limit).map(hit);
}
