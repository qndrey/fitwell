// The six app pictures of the main README (docs/images), 480 px wide: small copies of the website's screenshots, cut at the same height so the table stays even.
// Run after scripts/screenshots.ts, with the player's picture beside the others for a moment (the website does not use it):
//   SHOTS_OUT=<folder> npx tsx scripts/screenshots.ts hero-squat && PLAYER=<folder> npx tsx scripts/readme-pictures.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const SITE = '../landing/site/src/assets';
const OUT = '../../docs/images';
const PLAYER = process.env.PLAYER ?? SITE;
const WIDTH = 480;
const MAX_HEIGHT = 905;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: WIDTH, height: MAX_HEIGHT } });
for (const name of ['hero-squat', 'food', 'dashboard', 'review', 'shopping', 'muscles'])
  for (const theme of ['light', 'dark']) {
    const file = `${name}-${theme}.png`;
    const png = readFileSync(join(name === 'hero-squat' ? PLAYER : SITE, file)).toString('base64');
    await page.setContent(`<body style="margin:0"><img style="display:block;width:${WIDTH}px" src="data:image/png;base64,${png}">`);
    const height = Math.min(MAX_HEIGHT, Math.floor((await page.locator('img').boundingBox())!.height));
    await page.screenshot({ path: join(OUT, file), clip: { x: 0, y: 0, width: WIDTH, height } });
    console.log(file, WIDTH, height);
  }
await browser.close();
