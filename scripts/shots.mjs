// Takes screenshots of fixed views of the sky at desktop and phone sizes, for visual review.
//   node scripts/shots.mjs [--out shots/current] [--only <scene>]
//   node scripts/shots.mjs --compare shots/before shots/after
// Uses the Chrome installed on this machine (set CHROME_PATH to use another browser binary).
import { mkdirSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
const fail = (msg) => { console.error(msg); process.exit(1); };
const launch = () => chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' });

const VIEWPORTS = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
  'phone-wide': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};

// A fixed home so every run starts from the same place. Star numbers here are catalogue ids, as in culture files.
const HOME = { home: [1.9, -5.9, 24.6], homeStar: 91262, welcomed: true };

/** Each scene gets the page with the app loaded and returns when the view is ready to capture. */
const SCENES = {
  // Orion from Earth with the Western figures and artwork.
  'earth-orion': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' }),
  // The same sky zoomed far out, to check star sizes at a wide view.
  'earth-wide': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 110, culture: 'western' }),
  // Zoomed in on the Pleiades with no culture, to check star sizes at a narrow view.
  'earth-pleiades': (page) => scene(page, { pos: [0, 0, 0], look: 17702, fov: 12, culture: null }),
  // Chinese figures: several hundred names in one sky.
  'earth-chinese': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'chinese' }),
  // An AI-generated culture at its own vantage point.
  'ai-culture': (page) => scene(page, { pos: [36.93, -11.83, 322.1], look: 112519, fov: 70, culture: 'ai-canopy-tellers' }),
  // Western figures seen from 40 light-years away, where they bend.
  'bent-figures': (page) => scene(page, { pos: [30, 20, 15], look: 26311, fov: 60, culture: 'western' }),
  // The culture list.
  'drawer': async (page) => { await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' }); await page.click('#t-cultures'); },
  // A star card.
  'star-card': async (page) => {
    await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' });
    const { width, height } = page.viewportSize();
    await page.mouse.click(width / 2, height / 2);
    await page.waitForSelector('#card:not([hidden])');
  },
  // What a first-time visitor sees.
  'welcome': async (page) => {
    await page.evaluate((p) => localStorage.setItem('yo.profile', JSON.stringify({ ...p, welcomed: false })), HOME);
    await page.reload();
    await page.waitForSelector('#modal:not([hidden])');
  },
};

const scene = (page, s) => page.evaluate((s) => window.__yo.scene(s), s);

async function capture(out, only) {
  if (only && !SCENES[only]) fail(`No scene called "${only}". Scenes: ${Object.keys(SCENES).join(', ')}`);
  const server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'silent' });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const browser = await launch();
  const problems = [];
  try {
    for (const [vp, ctxOpts] of Object.entries(VIEWPORTS)) {
      for (const [name, run] of Object.entries(SCENES)) {
        if (only && name !== only) continue;
        // A fresh context per scene, so nothing saved by one scene leaks into the next.
        const ctx = await browser.newContext(ctxOpts);
        await ctx.addInitScript((p) => { if (!localStorage.getItem('yo.profile')) localStorage.setItem('yo.profile', JSON.stringify(p)); }, HOME);
        const page = await ctx.newPage();
        page.on('pageerror', (e) => problems.push(`${name}-${vp}: ${e.message}`));
        page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`${name}-${vp}: ${m.text()}`); });
        page.on('requestfailed', (r) => { if (!new URL(r.url()).pathname.startsWith('/api/')) problems.push(`${name}-${vp}: failed ${r.url()}`); });
        // There is no API server here, so /api calls fail by design; anything else failing is a problem.
        page.on('response', (r) => { if (r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/')) problems.push(`${name}-${vp}: ${r.status()} ${r.url()}`); });
        await page.goto(url);
        await page.waitForFunction(() => window.__yo, null, { timeout: 30_000 });
        await run(page);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(700); // artwork decode and fades settle
        mkdirSync(out, { recursive: true });
        await page.screenshot({ path: join(out, `${name}-${vp}.png`) });
        await ctx.close();
        console.log(`${name}-${vp}.png`);
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (problems.length) { console.log('\nPage errors:\n' + problems.join('\n')); process.exitCode = 1; }
}

/** Share of pixels that differ visibly between two runs, per image. */
async function compare(a, b) {
  for (const dir of [a, b]) if (!dir || !existsSync(dir)) fail('Usage: node scripts/shots.mjs --compare <before folder> <after folder>');
  const pngs = (dir) => readdirSync(dir).filter((f) => f.endsWith('.png')).sort();
  for (const f of pngs(a)) if (!existsSync(join(b, f))) console.log(`${f}: missing from ${b}`);
  const browser = await launch();
  try {
  const page = await browser.newPage();
  let worst = 0;
  for (const f of pngs(b)) {
    if (!existsSync(join(a, f))) { console.log(`${f}: new`); continue; }
    const uri = (dir) => 'data:image/png;base64,' + readFileSync(join(dir, f)).toString('base64');
    const share = await page.evaluate(async ([ua, ub]) => {
      const px = async (u) => {
        const img = new Image(); img.src = u; await img.decode();
        const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        return g.getImageData(0, 0, img.width, img.height);
      };
      const [x, y] = [await px(ua), await px(ub)];
      if (x.width !== y.width || x.height !== y.height) return 1;
      let n = 0;
      for (let i = 0; i < x.data.length; i += 4) {
        if (Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2]) > 48) n++;
      }
      return n / (x.data.length / 4);
    }, [uri(a), uri(b)]);
    worst = Math.max(worst, share);
    console.log(`${f}: ${(share * 100).toFixed(2)}% of pixels changed`);
  }
  console.log(`\nLargest change: ${(worst * 100).toFixed(2)}%`);
  } finally { await browser.close(); }
}

if (args[0] === '--compare') await compare(args[1], args[2]);
else await capture(opt('--out') ?? 'shots/current', opt('--only'));
