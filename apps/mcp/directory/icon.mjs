/* global console, process, Buffer, URL -- a Node script */
// Draws the Fitwell logo: an F cut out with scissors, with the white edge of a sticker, put on a little crooked. Everything is a drawn shape, so no font is needed.
// Usage: node apps/mcp/directory/icon.mjs   (needs Playwright's Chromium, or another one named in CHROMIUM). It writes every file the logo is in, all of them committed:
//   apps/mcp/directory/icon-512.png, apps/mcp/src/icons.ts           the directories and the server's own address
//   apps/landing/site/public/{icon-512.png,apple-touch-icon.png,favicon.ico,logo.svg}, docs/images/logo.png
// The name in the header of the site is this sticker as the F, with the rest in Figtree: apps/landing/site/src/components/logo.tsx.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const at = (p) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

const HOT = '#b9532f', SHEET = '#fffdf8', INK = '#1f1d1a', WALL = '#d9cdb6';
const cut = (points) => `M${points.map((p) => p.join(' ')).join('L')}Z`;

// The F, in a square of 512. No two edges are parallel: that is the clumsy part.
const F = cut([[104, 100], [402, 64], [412, 170], [264, 190], [268, 228], [362, 212], [374, 306], [274, 322], [288, 430], [134, 450]]);
const TILT = -4;
const sticker = ({ edge = 66, shadow = true } = {}) => `<g transform="rotate(${TILT} 256 256)" stroke-linejoin="round">${
  shadow ? `<path d="${F}" transform="translate(7 12)" fill="${INK}" stroke="${INK}" stroke-width="${edge}" opacity=".2"/>` : ''
}<path d="${F}" fill="${SHEET}" stroke="${SHEET}" stroke-width="${edge}"/><path d="${F}" fill="${HOT}" stroke="${HOT}" stroke-width="8"/></g>`;

const svg = (inner, box = '0 0 512 512') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${inner}</svg>`;
// Directories and phones round the corners themselves, so this one is a full square: the sticker on the wall.
const square = svg(`<rect width="512" height="512" fill="${WALL}"/><g transform="translate(256 256) scale(.9) translate(-252 -262)">${sticker()}</g>`);
const alone = svg(sticker(), '34 20 460 484');
// In a browser tab there is no room for a shadow, and the edge must stay visible on a dark tab.
const tab = svg(sticker({ edge: 72, shadow: false }), '32 32 448 448');

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
async function png(source, size) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${source}`);
  const out = await page.screenshot({ omitBackground: true });
  await page.close();
  return out;
}

const icon = await png(square, 512), touch = await png(square, 180);

// favicon.ico with PNG entries (supported by every current browser): 16, 32 and 48 px.
const sizes = [16, 32, 48];
const pngs = [];
for (const s of sizes) pngs.push(await png(tab, s));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  header.writeUInt8(s, e);
  header.writeUInt8(s, e + 1);
  header.writeUInt16LE(1, e + 4); // planes
  header.writeUInt16LE(32, e + 6); // bits per pixel
  header.writeUInt32LE(pngs[i].length, e + 8);
  header.writeUInt32LE(offset, e + 12);
  offset += pngs[i].length;
});
const favicon = Buffer.concat([header, ...pngs]);

const site = 'apps/landing/site/';
writeFileSync(at('apps/mcp/directory/icon-512.png'), icon);
writeFileSync(at(`${site}public/icon-512.png`), icon);
writeFileSync(at(`${site}public/apple-touch-icon.png`), touch);
writeFileSync(at(`${site}public/favicon.ico`), favicon);
writeFileSync(at(`${site}public/logo.svg`), `${alone}\n`);
writeFileSync(at('docs/images/logo.png'), await png(alone, 256));
await browser.close();

const served = { '/favicon.ico': favicon, '/icon-512.png': icon, '/apple-touch-icon.png': touch, '/logo.svg': Buffer.from(alone) };
let icons = readFileSync(at('apps/mcp/src/icons.ts'), 'utf8');
for (const [path, file] of Object.entries(served))
  icons = icons.replace(new RegExp(`('${path.replaceAll('.', '\\.')}': \\{[^}]*base64: ')[^']*`), (_, start) => start + file.toString('base64'));
writeFileSync(at('apps/mcp/src/icons.ts'), icons);
console.log(`written: icon ${icon.length} bytes, favicon ${favicon.length} bytes`);
