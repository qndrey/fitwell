// Light or dark: the chat decides, and only where it says nothing does the computer. A dark chat on a light computer (and the other way round) is common.
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import celebration from '../src/ui/generated/celebration';
import coach from '../src/ui/generated/coach';
import crew from '../src/ui/generated/crew';
import dashboard from '../src/ui/generated/dashboard';
import exercise from '../src/ui/generated/exercise';
import food from '../src/ui/generated/food';
import lift from '../src/ui/generated/lift';
import mealplan from '../src/ui/generated/mealplan';
import review from '../src/ui/generated/review';
import shopping from '../src/ui/generated/shopping';
import today from '../src/ui/generated/today';
import week from '../src/ui/generated/week';
import { closeAll, launch, openView, type OpenedView } from './support/viewHost';
import * as player from './support/workoutHost';

const VIEWS = { celebration, coach, crew, dashboard, exercise, food, lift, mealplan, review, shopping, today, week };
type Theme = 'light' | 'dark';
const LOOK = {
  light: { background: 'rgb(250, 248, 245)', text: 'rgb(31, 29, 26)', accent: '#b9532f' },
  dark: { background: 'rgb(27, 26, 24)', text: 'rgb(242, 239, 233)', accent: '#ec9a76' },
};
const COMBINATIONS: [chat: Theme | undefined, computer: Theme, shows: Theme][] = [
  ['light', 'light', 'light'],
  ['light', 'dark', 'light'],
  ['dark', 'light', 'dark'],
  ['dark', 'dark', 'dark'],
  [undefined, 'light', 'light'],
  [undefined, 'dark', 'dark'],
];

it('has the same dark colours for a dark chat and for a dark computer', () => {
  const css = readFileSync('ui/shared/tokens.css', 'utf8');
  const list = (head: string) => {
    const at = css.indexOf(head);
    expect(at, head).toBeGreaterThan(-1);
    return css.slice(at + head.length, css.indexOf('}', at)).split('\n').map((l) => l.trim()).filter(Boolean);
  };
  const chat = list(":root[data-theme='dark'] {");
  expect(chat.length).toBeGreaterThan(15);
  expect(chat).toEqual(list(":root:not([data-theme='light']) {"));
});

async function read(v: Pick<OpenedView, 'frame'>, chat: Theme | undefined) {
  // Without a theme from the chat there is nothing to wait for: the colours are there from the start.
  if (chat) await v.frame.locator(`html[data-theme="${chat}"]`).waitFor({ timeout: 15_000 });
  return v.frame.locator('body').evaluate((b) => {
    const s = (globalThis as unknown as { getComputedStyle(e: unknown): { backgroundColor: string; color: string; getPropertyValue(n: string): string } }).getComputedStyle(b);
    return { background: s.backgroundColor, text: s.color, accent: s.getPropertyValue('--accent').trim() };
  });
}

describe('the colours of a view', () => {
  beforeAll(launch, 60_000);
  afterAll(closeAll);

  const lookOf = async (html: string, chat: Theme | undefined, system: Theme, hostContext: Record<string, unknown> = {}) => {
    const v = await openView(html, { isError: true, content: [{ type: 'text', text: 'x' }] }, { system, hostContext: { theme: chat, ...hostContext } });
    const look = await read(v, chat);
    await v.page.close();
    return look;
  };

  it.each(Object.keys(VIEWS) as (keyof typeof VIEWS)[])('of %s follow the chat, and the computer only when the chat says nothing', async (name) => {
    const seen = await Promise.all(COMBINATIONS.map(([chat, computer]) => lookOf(VIEWS[name], chat, computer)));
    seen.forEach((look, i) => expect(look, `chat ${COMBINATIONS[i]![0] ?? 'silent'}, computer ${COMBINATIONS[i]![1]}`).toEqual(LOOK[COMBINATIONS[i]![2]]));
  }, 60_000);

  it('keep the background and text the chat sends, with the accent that belongs to its theme', async () => {
    const styles = { variables: { '--color-background-primary': 'light-dark(#ffffff, #212121)', '--color-text-primary': 'light-dark(#0d0d0d, #fafafa)' } };
    expect(await lookOf(dashboard, 'dark', 'light', { styles })).toEqual({ background: 'rgb(33, 33, 33)', text: 'rgb(250, 250, 250)', accent: LOOK.dark.accent });
    expect(await lookOf(dashboard, 'light', 'dark', { styles })).toEqual({ background: 'rgb(255, 255, 255)', text: 'rgb(13, 13, 13)', accent: LOOK.light.accent });
  }, 40_000);
});

describe('the workout player', () => {
  beforeAll(player.launchBrowser, 60_000);
  afterEach(player.closeOpened);
  afterAll(player.closeBrowser);

  const finished = () => player.plan([player.ex('Squat', [player.closed('1')], { muscles: [['quadriceps', 1], ['glutes', 0.5]] })], [], { finished: true });

  it.each(COMBINATIONS)('in a %s chat on a %s computer is %s', async (chat, system, shows) => {
    expect(await read(await player.openView(finished(), { system, hostContext: { theme: chat } }), chat)).toEqual(LOOK[shows]);
  }, 40_000);

  it('gives the figure and its legend the dark colours also when the chat sends one value for both themes', async () => {
    const swatch = async (chat: Theme, background: string) => {
      const v = await player.openView(finished(), { system: chat === 'dark' ? 'light' : 'dark', hostContext: { theme: chat, styles: { variables: { '--color-background-primary': background } } } });
      const first = v.frame.locator('.report-list .swatch').first();
      await first.waitFor({ state: 'attached' });
      return first.evaluate((e) => (e as unknown as { style: { background: string } }).style.background);
    };
    const [dark, light] = [await swatch('dark', '#212121'), await swatch('light', '#ffffff')];
    expect(dark).not.toBe(light);
    expect(await swatch('dark', 'light-dark(#ffffff, #212121)')).toBe(dark);
    expect(await swatch('light', 'light-dark(#ffffff, #212121)')).toBe(light);
  }, 60_000);
});
