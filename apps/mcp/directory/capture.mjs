/* global process, console, document, fitwellMotion -- a Node script; the page globals are used inside waitForFunction and evaluate (they run in the browser) */
// Captures the views of the Claude directory listing from the local dev host as PNGs: the whole view, 1290 px wide, in the dark theme.
// Usage (see README.md here), from apps/mcp: node directory/capture.mjs [output folder] [light|dark]
import { join } from 'node:path';
import { chromium } from 'playwright';

const outDir = process.argv[2] ?? join(import.meta.dirname, '../../landing/site/public/directory');
const theme = process.argv[3] === 'light' ? 'light' : 'dark';

const current = (f, key) => f.locator(`[aria-roledescription="card"]:not([inert]) [data-key="${key}"]`).first();
/** The squat and the first set of the superset are done, and the first card shows the results so far. */
async function trainABit(page, f) {
  await current(f, 'overview-go').click();
  await page.waitForTimeout(1200);
  for (let i = 0; i < 40 && !/^4 of/.test((await f.locator('.counter').first().textContent()) ?? ''); i++) {
    for (const key of ['rest-skip', 'rest-start', 'log']) {
      if (await current(f, key).count()) {
        await current(f, key).click();
        break;
      }
    }
    await page.waitForTimeout(750); // the player ignores a tap for 600 ms after the last one
  }
  await f.locator('[data-strip]').click();
}
const turnSquat = (page, f) =>
  f.locator('body').evaluate(() => {
    fitwellMotion.seek(0.55);
    fitwellMotion.rotate(0.8, 0.2);
  });

const VIEWS = [
  { name: '1-workout-player', query: 'view=workout&sample=a2', act: trainABit },
  { name: '2-dashboard', query: 'view=dashboard' },
  { name: '3-weekly-review', query: 'view=review' },
  { name: '4-shopping-list', query: 'view=shopping' },
  { name: '5-exercise-guide', query: 'view=exercise&q=barbell%20squat', act: turnSquat },
];

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 520, height: 2600 }, deviceScaleFactor: 3, colorScheme: theme });
// Side by side: only the workout writes to the demo data.
await Promise.all(VIEWS.map(async (v) => {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:8788/?theme=${theme}&maxh=0&${v.query}`);
  await page.waitForFunction(() => [...document.querySelectorAll('#log li')].some((l) => l.textContent.includes('initialized')), null, { timeout: 30000 });
  await page.waitForTimeout(5000); // the figure and the charts
  if (v.act) await v.act(page, page.frameLocator('#view'));
  await page.addStyleTag({ content: '#view { border-radius: 0 !important }' }); // the page behind the dev host's round corners would show
  await page.waitForTimeout(1500);
  await page.mouse.move(2, 2);
  const box = await page.locator('#view').boundingBox();
  const clip = { x: box.x + 1, y: box.y + 1, width: box.width - 2, height: box.height - 2 };
  await page.screenshot({ path: join(outDir, `${v.name}.png`), clip });
  console.log(v.name, Math.round(clip.width * 3), 'x', Math.round(clip.height * 3), errors.length ? `errors: ${errors.join(' | ')}` : '');
  await page.close();
}));
await browser.close();
