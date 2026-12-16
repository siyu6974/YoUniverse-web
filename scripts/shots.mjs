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
/** In front of a nebula, `k` of its radii from its middle on the side that faces Earth. */
async function nebula(page, name, k) {
  const pos = await page.evaluate(async ([name, k]) => { const o = (await import('/src/objects.ts')).OBJECTS.find((x) => x.name === name); return o.pos.map((x) => x * (1 - (o.r * k) / o.dist)); }, [name, k]);
  await scene(page, { pos, look: 26311, fov: 60, culture: null });
  await page.evaluate(async (pos) => { const { cam } = window.__yo, { yawPitchOf } = await import('/src/math.ts'); Object.assign(cam, yawPitchOf(pos)); }, pos);
  await page.waitForTimeout(1500);
}

const SCENES = {
  // Orion from Earth with the Western figures and artwork.
  'earth-orion': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' }),
  // The same sky zoomed far out, to check star sizes at a wide view.
  'earth-wide': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 110, culture: 'western' }),
  // Zoomed in on the Pleiades with no culture, to check star sizes at a narrow view.
  'earth-pleiades': (page) => scene(page, { pos: [0, 0, 0], look: 17702, fov: 12, culture: null }),
  // Chinese figures: several hundred names in one sky.
  'earth-chinese': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'chinese' }),
  // Where the catalogue runs out (needs the deep sky files to show its percentage rather than the base catalogue's).
  'edge': (page) => scene(page, { pos: [0, 2500, 2200], look: 26311, fov: 70, culture: null }),
  // The middle of the Milky Way from Earth, with figures over its brightest part, and the whole galaxy from 2,500 light-years above it.
  'milky-way': (page) => scene(page, { pos: [0, 0, 0], look: 88635, fov: 90, culture: 'western' }),
  'galaxy': async (page) => {
    await scene(page, { pos: [-2169, -490, 1140], look: 88635, fov: 90, culture: null });
    await page.evaluate(async () => { const { cam } = window.__yo, { GALACTIC: [centre, , pole] } = await import('/src/milkyway.ts'), { yawPitchOf } = await import('/src/math.ts'); cam.up = pole; Object.assign(cam, yawPitchOf(centre, pole)); cam.pitch = -0.2; });
    await page.waitForTimeout(1500);
  },
  // Seen from outside, from inside, and a burst star's shell.
  'orion-nebula': (page) => nebula(page, 'Orion Nebula', 2.4),
  'orion-nebula-inside': (page) => nebula(page, 'Orion Nebula', 0.5),
  'veil-nebula': (page) => nebula(page, 'Veil Nebula', 2.4),
  'nebula-card': async (page) => {
    await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' });
    await page.keyboard.press('/');
    await page.fill('#search-input', 'orion neb');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2500);
  },
  // Two of the Earth cultures that bring their own illustrations. The Boorong sky is the same view as earth-orion with south up.
  'earth-boorong': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 90, culture: 'boorong' }),
  'earth-romanian': (page) => scene(page, { pos: [0, 0, 0], look: 26311, fov: 90, culture: 'romanian' }),
  // An AI-generated culture at its own vantage point.
  'ai-culture': (page) => scene(page, { pos: [36.93, -11.83, 322.1], look: 112519, fov: 70, culture: 'ai-canopy-tellers' }),
  // Western figures seen from 40 light-years away, where they bend.
  'bent-figures': (page) => scene(page, { pos: [30, 20, 15], look: 26311, fov: 60, culture: 'western' }),
  // The Plough 50,000 years from now with the clock open: the figure has bent and the stars have moved.
  'time': (page) => scene(page, { pos: [0, 0, 0], look: 62758, fov: 50, culture: 'western', years: 50000 }),
  // The same view today, for comparison.
  'time-now': (page) => scene(page, { pos: [0, 0, 0], look: 62758, fov: 50, culture: 'western' }),
  // The credits dialog, reached from help.
  'credits': async (page) => { await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' }); await page.click('#t-help'); await page.click('#modal-box button:has-text("Credits")'); },
  // Half a light-year from Sirius, where a flight to it ends, and almost on top of it: a bright star glows, a near one is a sun.
  'sirius-near': (page) => scene(page, { pos: [-1.518, 7.606, -2.329], look: 32263, fov: 60, culture: null }),
  'sirius-arrival': (page) => scene(page, { pos: [-1.6069, 8.0502, -2.4648], look: 32263, fov: 60, culture: null }),
  // Arriving at Proxima, a red dwarf: a small dim sun.
  'proxima-arrival': async (page) => {
    await scene(page, { pos: [0, 0, 0], look: 70667, fov: 60, culture: null });
    await page.evaluate(() => window.__yo.arrive(70667));
  },
  // The same sun at the edge of the screen, where its glow must not vanish before it has left.
  'sirius-edge': async (page) => { await scene(page, { pos: [-1.6069, 8.0502, -2.4648], look: 32263, fov: 60, culture: null }); await page.evaluate(() => { const { cam } = window.__yo; cam.pitch -= cam.fov * Math.PI / 360; }); },
  // The culture list.
  'drawer': async (page) => { await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' }); await page.click('#t-cultures'); },
  // A star card.
  'star-card': async (page) => {
    await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' });
    const { width, height } = page.viewportSize();
    await page.mouse.click(width / 2, height / 2);
    await page.waitForSelector('#card:not([hidden])');
  },
  // Search results for a designation.
  'search': async (page) => {
    await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' });
    await page.click('#search-open');
    await page.fill('#search-input', 'ori');
    await page.waitForSelector('#search-results li');
  },
  // After choosing a search result: the view turns to the star and its card opens.
  'search-chosen': async (page) => {
    await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: 'western' });
    await page.click('#search-open');
    await page.fill('#search-input', 'sirius');
    await page.press('#search-input', 'Enter');
    await page.waitForSelector('#card:not([hidden])');
    await page.waitForTimeout(1800); // the turn towards the star
  },
  // A figure of the visitor's own, with the buttons to change it.
  'own-figure': (page) => ownFigure(page),
  // Changing its lines: the saved figure gives way to an editable draft.
  'own-figure-lines': async (page) => { await ownFigure(page); await page.click('#card button:has-text("Change lines")'); await page.waitForSelector('#editor-bar:not([hidden])'); },
  // Asking before deleting it.
  'own-figure-delete': async (page) => { await ownFigure(page); await page.click('#card button:has-text("Delete")'); await page.waitForSelector('#modal:not([hidden])'); },
  // What a first-time visitor sees.
  'welcome': async (page) => {
    await page.evaluate((p) => localStorage.setItem('yo.profile', JSON.stringify({ ...p, welcomed: false })), HOME);
    await page.reload();
    await page.waitForSelector('#modal:not([hidden])');
  },
  // Scenes below never reach a drawn sky, so they skip the wait for the app (boot: false).
  // The catalogue partly downloaded: the star positions never arrive, so the bar stops at the 29% the other file makes up.
  'loading': {
    boot: false,
    expect: /stars\.bin/,
    prepare: (page) => page.route('**/data/stars.bin', () => {}),
    run: (page) => page.waitForFunction(() => parseFloat(document.getElementById('loading-fill').style.width) > 20),
  },
  // The catalogue fails to download.
  'load-failed': {
    boot: false,
    expect: /stars\.bin|Failed to fetch/,
    prepare: (page) => page.route('**/data/stars.bin', (r) => r.abort()),
    run: (page) => page.waitForSelector('#loading-retry:not([hidden])'),
  },
  // A browser without WebGL2.
  'no-webgl': {
    boot: false,
    expect: /WebGL2 is not available/,
    prepare: (page) => page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return type === 'webgl2' ? null : real.call(this, type, ...rest); };
    }),
    run: (page) => page.waitForSelector('#loading-note:not([hidden])'),
  },
};

/** Gives the visitor a culture of their own at Earth, holding the Western Hunter under another name, and opens that figure's card. */
async function ownFigure(page) {
  await scene(page, { pos: [0, 0, 0], look: 26311, fov: 60, culture: null });
  await page.evaluate(async () => {
    const western = await (await fetch('cultures/western.json')).json();
    const hunter = western.constellations.find((k) => k.name === 'Hunter');
    await window.__yo.own({
      format: 'youniverse-culture', v: 1, id: 'shots-own', name: 'Lantern Sky', origin: 'mine', vantage: { pos: [0, 0, 0], label: 'Sol (Earth)' },
      constellations: [{ id: 'lantern', name: 'The Lantern Bearer', story: 'She carries the winter light across the river each night.', lines: hunter.lines }],
    });
  });
  await page.click('#search-open');
  await page.fill('#search-input', 'lantern');
  await page.press('#search-input', 'Enter');
  await page.waitForSelector('#card:not([hidden])');
  await page.waitForTimeout(1800); // the turn towards the figure
}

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
      for (const [name, def] of Object.entries(SCENES)) {
        const sc = typeof def === 'function' ? { run: def } : def, booted = sc.boot !== false;
        if (only && name !== only) continue;
        // A fresh context per scene, so nothing saved by one scene leaks into the next.
        const ctx = await browser.newContext(ctxOpts);
        await ctx.addInitScript((p) => { if (!localStorage.getItem('yo.profile')) localStorage.setItem('yo.profile', JSON.stringify(p)); }, HOME);
        const page = await ctx.newPage();
        // Scenes that break something on purpose name the one failure they expect (`expect`); anything else is a problem.
        const note = (msg) => { if (!sc.expect?.test(msg)) problems.push(`${name}-${vp}: ${msg}`); };
        page.on('pageerror', (e) => note(e.message));
        page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) note(m.text()); });
        page.on('requestfailed', (r) => { if (!new URL(r.url()).pathname.startsWith('/api/')) note(`failed ${r.url()}`); });
        // There is no API server here, so /api calls fail by design; anything else failing is a problem.
        page.on('response', (r) => { if (r.status() >= 400 && !new URL(r.url()).pathname.startsWith('/api/')) note(`${r.status()} ${r.url()}`); });
        await sc.prepare?.(page);
        await page.goto(url);
        if (booted) await page.waitForFunction(() => window.__yo, null, { timeout: 30_000 });
        await sc.run(page);
        if (booted) await page.waitForLoadState('networkidle');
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
