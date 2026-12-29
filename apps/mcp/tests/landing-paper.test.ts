// The landing site has its own project without tests, so its guards live here (like landing-tools.test.ts): text stays readable in both themes, and a new
// page is not forgotten in the list of pages to prerender or in the sitemap.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SITE = join(import.meta.dirname, '../../landing/site');
const read = (f: string) => readFileSync(join(SITE, f), 'utf8');

const css = read('src/styles.css');
/** The custom properties of the block that starts with `head`. */
function tokens(head: string) {
  const from = css.indexOf(head);
  expect(from, `no block ${head}`).toBeGreaterThan(-1);
  return Object.fromEntries([...css.slice(from, css.indexOf('}', from)).matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}
const light = tokens(':root {'), dark = tokens(':root[data-theme="dark"] {'), system = tokens(':root:not([data-theme="light"]) {');

const luminance = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
const PAIRS = [
  ['foreground', 'background'], ['foreground', 'floor'], ['foreground', 'card'], ['foreground', 'muted'],
  ['muted-foreground', 'background'], ['muted-foreground', 'floor'], ['muted-foreground', 'card'],
  ['amber', 'background'], ['amber', 'card'], ['primary-foreground', 'primary'],
  ['on-hot', 'hot'], ['on-contrast', 'contrast'], ['on-brick', 'brick'], ['on-sage', 'sage'], ['on-night', 'night'],
] as const;

describe('the colours of the landing site', () => {
  it.each([['light', light], ['dark', dark]] as const)('keep text readable in the %s theme', (_, t) => {
    const weak = PAIRS.map(([a, b]) => [`${a} on ${b}`, contrast(t[a]!, t[b]!)] as const).filter(([, c]) => !(c >= 4.5));
    expect(weak).toEqual([]);
  });

  it('are the same whether dark comes from the system or from the switch', () => {
    expect(system).toEqual(dark);
  });
});

describe('the pages of the landing site', () => {
  const pages = readdirSync(join(SITE, 'src/routes')).filter((f) => !f.startsWith('__') && !f.includes('$')).map((f) => `/${f.replace(/\.tsx$/, '').replace(/\.?index$/, '')}`);

  it('are all prerendered, and in the sitemap', () => {
    const listed = read('vite.config.ts'), sitemap = read('scripts/seo-files.mjs');
    expect(pages.length).toBeGreaterThan(4);
    expect(pages.filter((p) => !listed.includes(`{ path: "${p}" }`))).toEqual([]);
    expect(pages.filter((p) => p !== '/404' && !sitemap.includes('loc: `${SITE}' + p + '`'))).toEqual([]);
  });
});
