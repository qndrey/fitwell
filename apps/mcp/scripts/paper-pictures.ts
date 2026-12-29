// Makes the small pictures of the paper style that the views embed (ui/assets/paper/*.webp), with their white paper edge.
// The large cut-outs are not in git: they are in the local folder brand-assets/ of the main checkout (or set BRAND_ASSETS). The results are committed,
// so a normal build does not need this. Run it when a cut-out changes: npx tsx scripts/paper-pictures.ts
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright';

const main = dirname(execSync('git rev-parse --path-format=absolute --git-common-dir').toString().trim());
const KIT = join(process.env.BRAND_ASSETS ?? join(main, 'brand-assets'), 'toolkit');
if (!existsSync(KIT)) throw new Error(`${KIT} not found: the originals are kept locally, not in git`);
const OUT = 'ui/assets/paper';
mkdirSync(OUT, { recursive: true });

// name of the file, the cut-out, and its height in pixels: twice what the view shows.
const me = (name: string, src: string, h: number) => ({ name, src, h, person: true });
const PICTURES: { name: string; src: string; h: number; person?: boolean; out?: string }[] = [
  me('rope', 'poses/rope.png', 340),
  me('trip', 'poses/trip.png', 340),
  me('spill', 'poses/spill.png', 300),
  me('tape', 'poses/tape.png', 400),
  me('box', 'objects/box.png', 360),
  me('bags', 'objects/bags.png', 380),
  me('whistle', 'objects/whistle.png', 380),
  me('chef', 'objects/chef.png', 370),
  me('bench', 'objects/bench.png', 270),
  me('star', 'objects/star.png', 370),
  me('door', 'objects/door.png', 370),
  { name: 'trophy', src: 'objects/k-trophy.png', h: 150 },
  { name: 'team', src: 'poses/team.png', h: 330 },
  me('hold', 'objects/hold.png', 380),
  ...['cat', 'watermelon', 'potatoes', 'dog', 'toilet', 'fridge', 'washer', 'panda', 'motorbike', 'piano', 'car', 'cow', 'hippo', 'elephant', 'truck', 'plane', 'rocket', 'planet'].map((n) => ({ name: `o-${n}`, src: `objects/${n}.png`, h: 170 })),
  ...['weight', 'utensils', 'dumbbell', 'trending-up', 'list-check', 'ruler', 'calendar', 'bars', 'heart-pulse', 'lightbulb', 'bag', 'barcode'].map((n) => ({ name: `i-${n}`, src: `icons/${n}.png`, h: 72 })),
  ...['car', 'cow', 'hippo', 'elephant', 'truck', 'plane', 'rocket', 'planet'].map((n) => ({ name: `with-${n}`, src: `scenes/${n}.png`, h: n === 'car' || n === 'cow' || n === 'hippo' ? 360 : n === 'truck' ? 330 : 420 })),
];

// The same, large, for the pictures people share (1080 px wide). They are not in the views: the server hands them out one by one (src/tools/shareArt.ts).
const SHARE = 'ui/assets/share';
mkdirSync(SHARE, { recursive: true });
PICTURES.push(
  { ...me('hold', 'objects/hold.png', 880), out: SHARE },
  { ...me('tape', 'poses/tape.png', 880), out: SHARE },
  ...['cat', 'watermelon', 'potatoes', 'dog', 'toilet', 'fridge', 'washer', 'panda', 'motorbike', 'piano', 'car', 'cow'].map((n) => ({ name: `o-${n}`, src: `objects/${n}.png`, h: 330, out: SHARE })),
);

const browser = await chromium.launch();
const page = await browser.newPage();
let total = 0;
for (const p of PICTURES) {
  const r = (await page.evaluate(
    `(async ({ src, h, name, person }) => {
      const mk = (w, y) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(y) });
      const img = new Image(); img.src = src; await img.decode();
      const full = mk(img.width, img.height), f = full.getContext('2d', { willReadFrequently: true });
      f.drawImage(img, 0, 0);
      // What the green or blue screen left behind: green specks between the laces, a blue tint between the spokes.
      const d = f.getImageData(0, 0, full.width, full.height), a = d.data;
      for (let k = 0; k < a.length; k += 4) {
        const y = ((k / 4 / full.width) | 0) / full.height;
        if (name === 'o-motorbike') { const s = a[k + 2] - Math.max(a[k], a[k + 1]); if (s > 14) { a[k + 3] *= 1 - Math.min(1, (s - 14) / 30); a[k + 2] = Math.max(a[k], a[k + 1]); } }
        // Nothing on the person is green, except in the shopping bags: a green edge takes the colour of what it is an edge of.
        const m = Math.max(a[k], a[k + 2]);
        if (person && a[k + 1] > m + 6) { if (y > 0.84) a[k] = a[k + 1] = a[k + 2] = 24; else if (name !== 'bags') a[k + 1] = m; }
      }
      f.putImageData(d, 0, 0);
      if (name === 'o-motorbike') { f.lineCap = 'round'; f.strokeStyle = '#8c9296'; f.lineWidth = 4; f.beginPath(); f.moveTo(193, 22); f.quadraticCurveTo(204, 40, 214, 58); f.stroke(); }
      const edge = Math.max(3, Math.round(h / 75)), pad = edge + 2, k = (h - pad * 2) / full.height, w = Math.round(full.width * k) + pad * 2;
      const cut = mk(w, h), c = cut.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(full, pad, pad, w - pad * 2, h - pad * 2);
      const paper = mk(w, h), q = paper.getContext('2d'); q.drawImage(cut, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#fffdf8'; q.fillRect(0, 0, w, h);
      const out = mk(w, h), g = out.getContext('2d');
      for (let t = 0; t < 40; t++) g.drawImage(paper, Math.cos((t * Math.PI) / 20) * edge, Math.sin((t * Math.PI) / 20) * edge);
      g.drawImage(cut, 0, 0);
      return { w, h, url: out.toDataURL('image/webp', 0.8) };
    })(${JSON.stringify({ src: `data:image/png;base64,${readFileSync(join(KIT, p.src)).toString('base64')}`, h: p.h, name: p.name, person: p.person ?? false })})`,
  )) as { w: number; h: number; url: string };
  const bytes = Buffer.from(r.url.split(',')[1]!, 'base64');
  writeFileSync(join(p.out ?? OUT, `${p.name}.webp`), bytes);
  if (!p.out) total += bytes.length;
  console.log(`${p.out ? 'share ' : ''}${p.name.padEnd(14)} [${r.w}, ${r.h}]  ${(bytes.length / 1024).toFixed(1)} KB`);
}
// The gym behind them: the part with the rack, as tall as a Story.
for (const [name, file] of [['gym-light', 'gym.jpg'], ['gym-dark', 'gym-night.jpg']] as const) {
  const url = (await page.evaluate(`(async (src) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 1080, height: 1920 });
    c.getContext('2d').drawImage(img, 1270, 0, 1080, 1920, 0, 0, 1080, 1920);
    return c.toDataURL('image/webp', 0.72);
  })(${JSON.stringify(`data:image/jpeg;base64,${readFileSync(join(KIT, file)).toString('base64')}`)})`)) as string;
  const bytes = Buffer.from(url.split(',')[1]!, 'base64');
  writeFileSync(join(SHARE, `${name}.webp`), bytes);
  console.log(`share ${name}  ${(bytes.length / 1024).toFixed(1)} KB`);
}
await browser.close();
console.log(`together ${(total / 1024).toFixed(0)} KB`);
