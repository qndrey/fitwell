// The paper colours (ui/shared/tokens.css) lie on backgrounds that belong to the chat, not to Fitwell. So their contrast is checked on the backgrounds the
// views get in ChatGPT and in Claude and on Fitwell's own, in both themes: 4.5 for text, 3 for the lines and bars of a chart.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PAGE_PICTURES } from '../src/auth/pagePictures';

const UI = join(import.meta.dirname, '../ui');
const tokens = readFileSync(join(UI, 'shared/tokens.css'), 'utf8');
function block(head: string, from = 0) {
  const at = tokens.indexOf(head, from);
  expect(at, head).toBeGreaterThan(-1);
  return Object.fromEntries([...tokens.slice(at, tokens.indexOf('}', at)).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/g)].map((m) => [m[1]!, m[2]!]));
}
const light = block(':root {');
const dark = block(":root:not([data-theme='light']) {");

const luminance = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

// The page and the card of each app: Fitwell's fallback, a white page with a light grey card, and the darkest and lightest dark pages in use.
const BACKGROUNDS = {
  light: ['#faf8f5', '#f1ede7', '#ffffff', '#f4f4f4', '#f5f4ed'],
  dark: ['#1b1a18', '#262421', '#212121', '#303030', '#30302e'],
};

describe.each([['light', light, BACKGROUNDS.light], ['dark', dark, BACKGROUNDS.dark]] as const)('the paper colours in the %s theme', (_, t, backgrounds) => {
  it('keep words on the main button, the title and a filled mark readable', () => {
    for (const [ink, fill] of [['on-btn', 'btn'], ['on-strip', 'strip'], ['on-accent', 'accent']] as const) expect(contrast(t[ink]!, t[fill]!), `${ink} on ${fill}`).toBeGreaterThanOrEqual(4.5);
  });

  it('keep the "Logged" stamp readable on every background', () => {
    for (const bg of backgrounds) expect(contrast(t.stamp!, bg), `stamp on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it('keep the three chart colours visible on every background', () => {
    for (const series of ['accent', 'series-2', 'series-3']) for (const bg of backgrounds) expect(contrast(t[series]!, bg), `${series} on ${bg}`).toBeGreaterThanOrEqual(3);
  });
});

describe('the paper look', () => {
  const views = readdirSync(UI, { withFileTypes: true }).filter((d) => d.isDirectory() && !['shared', 'assets', 'miniapp'].includes(d.name)).map((d) => d.name);

  it('is in every view, and no view brings an accent of its own', () => {
    expect(views.length).toBe(13);
    for (const v of views) {
      const css = readFileSync(join(UI, v, 'style.css'), 'utf8');
      expect(/shared\/(paper|panel)\.css/.test(css), v).toBe(true);
      expect(/--(accent|btn|strip)\s*:/.test(css), `${v} sets its own accent`).toBe(false);
    }
  });

  it('never tilts a button, a field or a table', () => {
    const tilted = [...readFileSync(join(UI, 'shared/paper.css'), 'utf8').matchAll(/([^{}]+)\{[^{}]*rotate\([^{}]*\}/g)].map((m) => m[1]!.replace(/\/\*[\s\S]*?\*\//g, '').trim());
    expect(tilted.length).toBeGreaterThan(2);
    // What tilts is the last part of the selector: the picture inside a tab may, the tab itself may not.
    for (const s of tilted.flatMap((x) => x.split(','))) expect(s.trim().split(/[\s>+~]+(?![^[(]*[\])])/).pop(), s).not.toMatch(/button|\.btn|\.primary|\.quiet|\.step|input|table|svg/);
  });
});

describe('the paper pictures', () => {
  /** Width and height from the header of a WebP file with transparency (VP8X). */
  const size = (file: string) => {
    const b = readFileSync(join(UI, 'assets/paper', file));
    expect(b.toString('latin1', 12, 16), file).toBe('VP8X');
    return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
  };

  it('are declared with their real size, so nothing jumps when they load, and every file is used', () => {
    const used: string[] = [];
    for (const f of ['shared/pictures.ts', 'shared/paperIcons.ts', 'workout/loads.ts', 'dashboard/scenes.ts', 'dashboard/stickers.ts']) {
      const code = readFileSync(join(UI, f), 'utf8');
      const files = new Map([...code.matchAll(/import (\w+) from '\.\.\/assets\/paper\/([\w-]+\.webp)'/g)].map((m) => [m[1]!, m[2]!]));
      const sizes = [...code.matchAll(/\{ src: (\w+), w: (\d+), h: (\d+) \}/g)];
      expect(sizes.length).toBe(files.size);
      for (const [, name, w, h] of sizes) expect([Number(w), Number(h)], files.get(name!)).toEqual(size(files.get(name!)!));
      used.push(...files.values());
    }
    for (const [name, wh] of Object.entries(PAGE_PICTURES)) expect([...wh], name).toEqual(size(`${name}.webp`));
    expect([...new Set(used)].sort()).toEqual(readdirSync(join(UI, 'assets/paper')).sort());
  });

  it('are decoration: no alt text, and no jokes on the goal weight or the food log', () => {
    expect(readFileSync(join(UI, 'shared/picture.ts'), 'utf8')).toContain("alt: ''");
    expect(readFileSync(join(UI, 'celebration/main.ts'), 'utf8')).toMatch(/c\.kind === 'goal_weight' \? badge\(c\)/);
    expect([...readFileSync(join(UI, 'food/main.ts'), 'utf8').matchAll(/tripped\([^;]*/g)].every((m) => m[0].includes('undefined, false)'))).toBe(true);
  });
});
