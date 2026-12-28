// Fitwell runs in Claude, ChatGPT and other apps, and a view cannot tell for sure which one it is in. So what a person reads says "agent"; Claude is named
// only as a product: beside ChatGPT, or as the model that runs on a person's own key.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');
const files = ['ui', 'src'].flatMap((dir) => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.includes('generated')).map((f) => join(dir, f)));
const PRODUCT = /Claude(?= or ChatGPT|, ChatGPT| Haiku| Sonnet| Pro\b)/g;

describe('the wording for the assistant', () => {
  it('names no single app in views, pages, emails and messages', () => {
    expect(files.length).toBeGreaterThan(100);
    const named = files.flatMap((f) =>
      readFileSync(join(ROOT, f), 'utf8').split('\n').flatMap((line, i) => {
        const code = /^\s*(\/\/|\*|\/\*)/.test(line) ? '' : line.replace(/(^|\s)\/\/ .*$/, '').replace(/\/\*.*?\*\//g, '');
        return code.replace(PRODUCT, '').includes('Claude') ? [`${f}:${i + 1}`] : [];
      }),
    );
    expect(named).toEqual([]);
  });
});
