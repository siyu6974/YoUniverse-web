// Downloads the star rows the deep catalogue is built from out of the Gaia archive (ESA, Gaia DR3), about 260 MB.
//   node scripts/fetch-gaia.mjs <output folder>
// Two sets: every star within 1 kpc that is at least as luminous as an orange dwarf (M_G < 6), and giants (M_G < 0) out to 3 kpc.
// The archive stops a query after 60 seconds, so the sky is fetched in patches (Gaia's source ids run along HEALPix patches).
// A patch that did not finish is split and asked for again; finished ones are kept, so the script can be stopped and restarted.
import { mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { join } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/fetch-gaia.mjs <output folder>'); process.exit(1); }
mkdirSync(out, { recursive: true });

// Patches are counted in HEALPix level 8 pixels: source_id = pixel * 2^43 and up, 786,432 of them over the sky.
const PIXELS = 12 * 4 ** 8, ID = 2n ** 43n;
const int = (expr, name) => `CAST(ROUND(${expr},0) AS INTEGER) AS ${name}`;
const COLS = [int('ra*10000', 'ra'), int('dec*10000', 'de'), int('parallax*1000', 'plx'), int('pmra', 'pa'), int('pmdec', 'pd'), int('radial_velocity', 'rv'), int('phot_g_mean_mag*100', 'g'), int('bp_rp*100', 'c')].join(',');
const brighter = (m) => `parallax < 100*POWER(10,(${m}-phot_g_mean_mag)/5)`;
const SETS = {
  near: { where: `parallax>1 AND parallax_over_error>5 AND ${brighter(6)}`, step: 1024 },
  far: { where: `parallax BETWEEN 0.3333 AND 1 AND parallax_over_error>5 AND ${brighter(0)}`, step: 1024 },
};

const have = readdirSync(out).map((f) => f.match(/^(\w+)-(\d+)-(\d+)\.vot\.gz$/)).filter(Boolean).map((m) => ({ set: m[1], a: +m[2], b: +m[3] }));
/** What of [a, b] is not on disk yet. */
function missing(set, a, b) {
  const gaps = [];
  let at = a;
  for (const h of have.filter((h) => h.set === set && h.a >= a && h.b <= b).sort((p, q) => p.a - q.a)) { if (h.a > at) gaps.push([at, h.a - 1]); at = h.b + 1; }
  if (at <= b) gaps.push([at, b]);
  return gaps;
}
const queue = [];
for (const [set, s] of Object.entries(SETS)) for (let a = 0; a < PIXELS; a += s.step) for (const [x, y] of missing(set, a, a + s.step - 1)) queue.push({ set, a: x, b: y, tries: 0 });

async function worker() {
  for (let job; (job = queue.shift());) {
    const { set, a, b } = job, file = join(out, `${set}-${a}-${b}.vot.gz`);
    const body = new URLSearchParams({ REQUEST: 'doQuery', LANG: 'ADQL', FORMAT: 'votable_gzip', QUERY: `SELECT ${COLS} FROM gaiadr3.gaia_source WHERE ${SETS[set].where} AND source_id BETWEEN ${BigInt(a) * ID} AND ${BigInt(b + 1) * ID - 1n}` });
    try {
      const res = await fetch('https://gea.esac.esa.int/tap-server/tap/sync', { method: 'POST', body, signal: AbortSignal.timeout(180_000) });
      let buf = Buffer.from(await res.arrayBuffer());
      // Some replies arrive already unpacked, errors among them.
      const packed = buf[0] === 0x1f && buf[1] === 0x8b;
      const text = (packed ? gunzipSync(buf) : buf).toString('latin1');
      if (!packed) buf = gzipSync(buf);
      // The status after the table is the one that counts: rows are streamed before a timeout is known.
      const bad = text.match(/QUERY_STATUS" value="(?:ERROR|OVERFLOW)"[\s\S]{0,120}/);
      if (!res.ok || bad || !text.trimEnd().endsWith('</VOTABLE>')) throw new Error(`HTTP ${res.status} ${(bad?.[0] ?? text.slice(0, 200)).replace(/\s+/g, ' ')}`);
      writeFileSync(file + '.part', buf); renameSync(file + '.part', file);
      console.log(`${set} ${a} ok ${(buf.length / 1e6).toFixed(2)} MB, ${queue.length} left`);
    } catch (e) {
      const tries = job.tries + 1;
      console.log(`${set} ${a}-${b} ${e.message}`);
      if (b > a && /execution time|OVERFLOW|timeout/i.test(e.message)) {
        const mid = a + Math.floor((b - a) / 2);
        queue.push({ set, a, b: mid, tries: 0 }, { set, a: mid + 1, b, tries: 0 });
      } else if (tries > 8) { console.log(`GAVE UP ${set} ${a}-${b}`); process.exitCode = 1; } else { await new Promise((r) => setTimeout(r, 15_000 * tries)); queue.push({ ...job, tries }); }
    }
  }
}
// Two at a time, to be a considerate guest.
await Promise.all([worker(), worker()]);
console.log(queue.length || process.exitCode ? 'incomplete: run again' : 'done');
