// Asks the Gaia archive (ESA, Gaia DR3) for the total light of all its stars in each small patch of sky, about 28 MB in all.
//   node scripts/fetch-gaia-light.mjs <output folder>
// The sky has 786,432 patches (HEALPix level 8, a quarter of a degree wide). Each row: patch, stars, light in G, BP and RP.
// Stars brighter than magnitude 10 are left out: one of them would outshine its whole patch.
// The archive stops a query after 60 seconds; a part that did not finish is split. Finished parts are kept, so this can be restarted.
import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/fetch-gaia-light.mjs <output folder>'); process.exit(1); }
mkdirSync(out, { recursive: true });
const PIXELS = 12 * 4 ** 8, ID = 2n ** 43n, STEP = 1024;
const sum = (c, n) => `CAST(ROUND(SUM(phot_${c}_mean_flux),0) AS BIGINT) AS ${n}`;

const have = readdirSync(out).map((f) => f.match(/^(\d+)-(\d+)\.csv$/)).filter(Boolean).map((m) => [+m[1], +m[2]]).sort((p, q) => p[0] - q[0]);
const queue = [];
for (let a = 0; a < PIXELS; a += STEP) {
  let at = a;
  for (const [x, y] of have.filter(([x]) => x >= a && x < a + STEP)) { if (x > at) queue.push({ a: at, b: x - 1, tries: 0 }); at = y + 1; }
  if (at < a + STEP) queue.push({ a: at, b: a + STEP - 1, tries: 0 });
}

async function worker() {
  for (let job; (job = queue.shift());) {
    const { a, b, tries } = job, t0 = Date.now();
    const QUERY = `SELECT source_id/${ID} AS px, COUNT(*) AS n, ${sum('g', 'g')}, ${sum('bp', 'bp')}, ${sum('rp', 'rp')} FROM gaiadr3.gaia_source WHERE source_id BETWEEN ${BigInt(a) * ID} AND ${BigInt(b + 1) * ID - 1n} AND phot_g_mean_mag > 10 GROUP BY px`;
    try {
      const res = await fetch('https://gea.esac.esa.int/tap-server/tap/sync', { method: 'POST', body: new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'csv', QUERY }), signal: AbortSignal.timeout(120_000) });
      const text = (await res.text()).trim(), rows = text.split('\n').slice(1);
      // Every patch of the sky has stars, so a whole answer has a row for each.
      if (!res.ok || rows.length !== b - a + 1 || !rows.every((r) => /^\d+,\d+,\d*,\d*,\d*$/.test(r))) throw new Error(`HTTP ${res.status}, ${rows.length} rows of ${b - a + 1}: ${text.slice(0, 2000).match(/ERROR[\s\S]{0,160}/)?.[0].replace(/\s+/g, ' ') ?? ''}`);
      const file = join(out, `${a}-${b}.csv`);
      writeFileSync(file + '.part', text); renameSync(file + '.part', file);
      console.log(`${a}-${b} ok ${((Date.now() - t0) / 1000).toFixed(0)} s, ${queue.length} left`);
    } catch (e) {
      console.log(`${a}-${b} ${e.message}`);
      if (tries >= 1 && b > a && /execution time|rows of/i.test(e.message)) { const mid = (a + b) >> 1; queue.push({ a, b: mid, tries: 0 }, { a: mid + 1, b, tries: 0 }); }
      else if (tries > 6) { console.log(`GAVE UP ${a}-${b}`); process.exitCode = 1; }
      else { await new Promise((r) => setTimeout(r, 10_000 * (tries + 1))); queue.push({ a, b, tries: tries + 1 }); }
    }
  }
}
// Two at a time, to be a considerate guest.
await Promise.all([worker(), worker()]);
console.log(process.exitCode ? 'incomplete: run again' : 'done');
