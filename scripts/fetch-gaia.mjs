// Downloads the star rows the deep catalogue is built from out of the Gaia archive (ESA, Gaia DR3), about 260 MB.
//   node scripts/fetch-gaia.mjs <output folder>
// Two sets: every star within 1 kpc that is at least as luminous as an orange dwarf (M_G < 6), and giants (M_G < 0) out to 3 kpc.
// The archive stops a query after 60 seconds, so the rows are fetched in slices of its random index. A slice that did not
// finish is split in two and asked for again; finished slices are kept, so the script can be stopped and restarted.
import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/fetch-gaia.mjs <output folder>'); process.exit(1); }
mkdirSync(out, { recursive: true });

const END = 1_811_709_771; // random_index runs from 0 to one less than this in DR3
const int = (expr, name) => `CAST(ROUND(${expr},0) AS INTEGER) AS ${name}`;
const COLS = [int('ra*10000', 'ra'), int('dec*10000', 'de'), int('parallax*1000', 'plx'), int('pmra', 'pa'), int('pmdec', 'pd'), int('radial_velocity', 'rv'), int('phot_g_mean_mag*100', 'g'), int('bp_rp*100', 'c')].join(',');
const brighter = (m) => `parallax < 100*POWER(10,(${m}-phot_g_mean_mag)/5)`;
const SETS = {
  near: { where: `parallax>1 AND parallax_over_error>5 AND ${brighter(6)}`, step: 3_000_000 },
  far: { where: `parallax BETWEEN 0.3333 AND 1 AND parallax_over_error>5 AND ${brighter(0)}`, step: 30_000_000 },
};

const queue = [];
for (const [set, s] of Object.entries(SETS)) for (let a = 0; a < END; a += s.step) queue.push({ set, a, b: Math.min(END, a + s.step) - 1, tries: 0 });

/** Slices already on disk, including the halves of a split one, cover the whole of [a, b]. */
function covered(set, a, b) {
  const have = readdirSync(out).map((f) => f.match(/^(\w+)-(\d+)-(\d+)\.vot\.gz$/)).filter((m) => m && m[1] === set).map((m) => [+m[2], +m[3]]).filter(([x, y]) => x >= a && y <= b).sort((p, q) => p[0] - q[0]);
  let at = a;
  for (const [x, y] of have) { if (x !== at) return false; at = y + 1; }
  return at === b + 1;
}

async function worker() {
  for (let job; (job = queue.shift());) {
    const { set, a, b } = job, file = join(out, `${set}-${a}-${b}.vot.gz`);
    if (existsSync(file) || covered(set, a, b)) continue;
    const body = new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'votable_gzip', QUERY: `SELECT ${COLS} FROM gaiadr3.gaia_source WHERE ${SETS[set].where} AND random_index BETWEEN ${a} AND ${b}` });
    try {
      const res = await fetch('https://gea.esac.esa.int/tap-server/tap/sync', { method: 'POST', body, signal: AbortSignal.timeout(180_000) });
      const buf = Buffer.from(await res.arrayBuffer());
      const text = res.ok ? gunzipSync(buf).toString('latin1') : '';
      // The status after the table is the one that counts: rows are streamed before a timeout is known.
      if (!text.trimEnd().endsWith('</VOTABLE>') || /QUERY_STATUS" value="(ERROR|OVERFLOW)"/.test(text)) throw new Error(`HTTP ${res.status} ${text.match(/value="(?:ERROR|OVERFLOW)">?(.{0,90})/)?.[1] ?? ''}`);
      writeFileSync(file + '.part', buf); renameSync(file + '.part', file);
      console.log(`${set} ${a} ok ${(buf.length / 1e6).toFixed(2)} MB, ${queue.length} left`);
    } catch (e) {
      const tries = job.tries + 1;
      console.log(`${set} ${a}-${b} ${e.message}`);
      if (tries > 8) { console.log(`GAVE UP ${set} ${a}-${b}`); process.exitCode = 1; continue; }
      const mid = a + Math.floor((b - a) / 2);
      if (b - a > 200_000 && /execution time|OVERFLOW/i.test(e.message)) queue.push({ set, a, b: mid, tries }, { set, a: mid + 1, b, tries });
      else { await new Promise((r) => setTimeout(r, 15_000 * tries)); queue.push({ ...job, tries }); }
    }
  }
}
await Promise.all([worker(), worker(), worker()]);
console.log('done');
