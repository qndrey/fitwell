// The workout player in full screen (T11): the icon in the title bar where the host offers it, and in full screen a page that scrolls by itself, with the
// header and the dock kept in view and a short card filling the screen. The built view runs in a real Chromium, as in the other player tests.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cardsOf, closeBrowser, closeOpened, counterText, ex, jumpTo, launchBrowser, openView, plan, set, settled, type Dom, type Opened } from './support/workoutHost';

beforeAll(launchBrowser);
afterAll(closeBrowser);
afterEach(closeOpened);

const FULL = { hostContext: { availableDisplayModes: ['inline', 'fullscreen'] } };
const FRAME = 640; // the height a phone gives a full screen view, roughly
const tall = () => plan([ex('Squat', Array.from({ length: 12 }, (_, i) => set(String(i + 1))))]);
const short = () => plan([ex('Curl', [set('1')])]);

const enter = (v: Opened) => v.frame.getByRole('button', { name: 'Show this full screen' });
const leave = (v: Opened) => v.frame.getByRole('button', { name: 'Exit full screen' });
const send = (v: Opened, params: Record<string, unknown>) => v.page.evaluate((m) => (globalThis as unknown as Dom).window.__send(m), { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params });
/** The host gives the view a full screen frame: a frame of a phone's height, and the host-context change that says so. */
async function goFullScreen(v: Opened) {
  await v.page.locator('#v').evaluate((el, h) => (el.style.height = `${h}px`), FRAME);
  await send(v, { displayMode: 'fullscreen' });
  await expect.poll(() => v.frame.locator('html.fullscreen').count()).toBe(1);
}
const html = (v: Opened) => v.frame.locator('html');
const box = async (l: ReturnType<Opened['frame']['locator']>) => (await l.boundingBox())!;

async function onExerciseCard(p: ReturnType<typeof tall>, o: Parameters<typeof openView>[1] = FULL) {
  const v = await openView(p, o);
  await jumpTo(v, 1);
  await expect.poll(() => counterText(v)).toBe(`2 of ${p.exercises.length + p.cardio.length + 2}`);
  await settled(v);
  return v;
}

describe('the button', () => {
  it('is not there on a host that does not offer full screen: the title bar is as it was', async () => {
    const v = await openView(short());
    await v.frame.locator('.titlebar').waitFor();
    expect(await v.frame.locator('.fs-icon').isHidden()).toBe(true);
    expect(await v.frame.getByRole('button', { name: /full screen/i }).count()).toBe(0);
    // The clock is still the last thing before ›.
    expect(await v.frame.locator('.titleextra .clock').count()).toBe(1);
  });

  it('is an icon in the title bar, beside the clock, where the host offers it', async () => {
    const v = await openView(short(), FULL);
    await enter(v).waitFor();
    expect(await v.frame.locator('.titlebar .titleextra').getByRole('button', { name: 'Show this full screen' }).count()).toBe(1);
    const b = await box(enter(v));
    expect(b.width).toBeGreaterThanOrEqual(44);
    expect(b.height).toBeGreaterThanOrEqual(44);
    // Nothing is pushed out of the title bar at a phone's width.
    expect(await v.inView(() => (globalThis as unknown as Dom).document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  });

  it('asks the host for full screen and for the page back', async () => {
    const v = await openView(short(), FULL);
    await enter(v).click();
    await expect.poll(() => leave(v).isVisible()).toBe(true);
    await leave(v).click();
    await expect.poll(() => enter(v).isVisible()).toBe(true);
    expect(v.displayRequests).toEqual(['fullscreen', 'inline']);
  });
});

describe('in full screen', () => {
  const slideOf = (v: Opened, pos = 1) => cardsOf(v).nth(pos).locator('xpath=..');
  const scrollInfo = (v: Opened, pos = 1) => slideOf(v, pos).evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, overflowY: (globalThis as unknown as { getComputedStyle(e: unknown): { overflowY: string } }).getComputedStyle(el).overflowY }));
  const bottomOf = async (l: ReturnType<Opened['frame']['locator']>) => {
    const b = await box(l);
    return b.y + b.height;
  };

  it('a card taller than the screen scrolls by itself, and the page around it does not', async () => {
    const v = await onExerciseCard(tall());
    await goFullScreen(v);
    const m = await scrollInfo(v);
    expect(m.overflowY).toBe('auto');
    expect(m.scroll).toBeGreaterThan(m.client + 60);
    // The frame is exactly one screen: nothing moves the whole page.
    expect(await html(v).evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
    const moved = await slideOf(v).evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    });
    expect(moved).toBeGreaterThan(60);
  });

  it('keeps the header where it is while the card scrolls, so the cards can still be moved between', async () => {
    const v = await onExerciseCard(tall());
    await goFullScreen(v);
    const before = await box(v.frame.locator('.head'));
    await slideOf(v).evaluate((el) => (el.scrollTop = el.scrollHeight));
    const head = await box(v.frame.locator('.head'));
    expect(Math.abs(head.y - before.y)).toBeLessThanOrEqual(1);
    expect(head.y).toBeGreaterThanOrEqual(0);
    expect(await v.frame.locator('.head').getByRole('button', { name: 'Exit full screen' }).isVisible()).toBe(true);
  });

  it('keeps the dock at the bottom of the screen, at the top of the card and after scrolling it', async () => {
    const v = await onExerciseCard(tall());
    await goFullScreen(v);
    const dock = cardsOf(v).nth(1).locator('.dock');
    for (const at of [0, 0.5, 1]) {
      await slideOf(v).evaluate((el, f) => (el.scrollTop = (el.scrollHeight - el.clientHeight) * f), at);
      const bottom = await bottomOf(dock);
      expect(bottom, `scrolled to ${at}`).toBeLessThanOrEqual(FRAME + 1);
      expect(bottom, `scrolled to ${at}`).toBeGreaterThan(FRAME - 14);
    }
  });

  it('a short card fills the screen, so its dock is at the bottom and not halfway down', async () => {
    const v = await onExerciseCard(short());
    const inline = await bottomOf(cardsOf(v).nth(1).locator('.dock'));
    await goFullScreen(v);
    await expect.poll(async () => bottomOf(cardsOf(v).nth(1).locator('.dock'))).toBeGreaterThan(FRAME - 14);
    expect(await bottomOf(cardsOf(v).nth(1).locator('.dock'))).toBeLessThanOrEqual(FRAME + 1);
    // Inline it was where the 440 px minimum puts it: higher up, which is the point.
    expect(inline).toBeLessThan(FRAME - 40);
  });

  it('does not scroll sideways, and the cards still swipe', async () => {
    const v = await onExerciseCard(tall());
    await goFullScreen(v);
    expect(await html(v).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await jumpTo(v, 0);
    await expect.poll(() => counterText(v)).toMatch(/^1 of/);
    await jumpTo(v, 1);
    await expect.poll(() => counterText(v)).toMatch(/^2 of/);
  });

  it('can still be used: the set is logged from the dock without scrolling to find it', async () => {
    const v = await onExerciseCard(tall());
    await goFullScreen(v);
    await cardsOf(v).nth(1).locator('.dock').getByRole('button', { name: 'Log set', exact: true }).click();
    await expect.poll(() => v.calls.some((c) => c.name === 'log_set')).toBe(true);
  });

  it('goes back to the inline layout when the host takes full screen away, even from its own controls', async () => {
    const v = await onExerciseCard(short());
    await goFullScreen(v);
    await send(v, { displayMode: 'inline' });
    await expect.poll(() => v.frame.locator('html.fullscreen').count()).toBe(0);
    expect(await scrollInfo(v)).toMatchObject({ overflowY: 'visible' });
    await expect.poll(() => enter(v).isVisible()).toBe(true);
  });

  it('follows the frame changing size (the screen turning): the dock stays at the bottom', async () => {
    const v = await onExerciseCard(short());
    await goFullScreen(v);
    for (const h of [420, 900]) {
      await v.page.locator('#v').evaluate((el, n) => (el.style.height = `${n}px`), h);
      await expect.poll(async () => Math.round(await bottomOf(cardsOf(v).nth(1).locator('.dock')))).toBeGreaterThan(h - 14);
      expect(await bottomOf(cardsOf(v).nth(1).locator('.dock'))).toBeLessThanOrEqual(h + 1);
    }
  });
});

const slideOf = (v: Opened, pos = 1) => cardsOf(v).nth(pos).locator('xpath=..');
const bottomOf = async (l: ReturnType<Opened['frame']['locator']>) => {
  const b = await box(l);
  return b.y + b.height;
};

describe('side margins in full screen', () => {
  const WIDTH = 375;
  const SIDE = 16;
  it('the title bar, the card and the dock keep a margin from both edges, on a host with and without insets', async () => {
    for (const hostContext of [{ availableDisplayModes: ['inline', 'fullscreen'] }, { availableDisplayModes: ['inline', 'fullscreen'], platform: 'mobile' }]) {
      const v = await onExerciseCard(short(), { hostContext });
      await goFullScreen(v);
      const current = cardsOf(v).nth(1);
      for (const [name, l] of [['title bar', v.frame.locator('.head')], ['card', current], ['dock', current.locator('.dock')]] as const) {
        const b = await box(l);
        expect(b.x, `${name} left`).toBeGreaterThanOrEqual(SIDE - 1);
        expect(b.x + b.width, `${name} right`).toBeLessThanOrEqual(WIDTH - SIDE + 1);
      }
    }
  });

  it('inline is as it was: no side margin of its own', async () => {
    const v = await onExerciseCard(short(), FULL);
    expect((await box(v.frame.locator('.head'))).x).toBeLessThan(SIDE - 1);
  });
});

describe('keeps clear of the host\'s own controls (a phone host lays them over the view)', () => {
  const PHONE = { hostContext: { availableDisplayModes: ['inline', 'fullscreen'], platform: 'mobile' } };
  const top = async (v: Opened) => (await box(v.frame.locator('.head'))).y;

  it('uses the insets the host reports: the title bar starts below its top control and the dock ends above its bottom one', async () => {
    const v = await onExerciseCard(tall(), PHONE);
    await goFullScreen(v);
    await send(v, { safeAreaInsets: { top: 120, right: 0, bottom: 88, left: 0 } });
    await expect.poll(() => top(v)).toBeGreaterThanOrEqual(120);
    const dock = cardsOf(v).nth(1).locator('.dock');
    await expect.poll(async () => bottomOf(dock)).toBeLessThanOrEqual(FRAME - 88 + 1);
    expect(await bottomOf(dock)).toBeGreaterThan(FRAME - 88 - 14);
    // The card still scrolls, and the dock stays where it is.
    await slideOf(v).evaluate((el) => (el.scrollTop = el.scrollHeight));
    expect(await bottomOf(dock)).toBeLessThanOrEqual(FRAME - 88 + 1);
  });

  it('a phone host that reports nothing gets the measured default from Claude\'s phone app (104 above, 96 below)', async () => {
    const v = await onExerciseCard(short(), PHONE);
    await goFullScreen(v);
    await expect.poll(() => top(v)).toBeGreaterThanOrEqual(104);
    expect(await bottomOf(cardsOf(v).nth(1).locator('.dock'))).toBeLessThanOrEqual(FRAME - 96 + 1);
  });

  it('a host that is not a phone and reports nothing keeps the whole screen', async () => {
    const v = await onExerciseCard(short(), FULL);
    await goFullScreen(v);
    expect(await top(v)).toBeLessThan(40);
    expect(await bottomOf(cardsOf(v).nth(1).locator('.dock'))).toBeGreaterThan(FRAME - 14);
  });

  it('is only for full screen: going back to inline takes the space away again', async () => {
    const v = await onExerciseCard(short(), PHONE);
    await goFullScreen(v);
    await expect.poll(() => html(v).evaluate((el) => el.classList.contains('host-fs'))).toBe(true);
    await send(v, { displayMode: 'inline' });
    await expect.poll(() => html(v).evaluate((el) => el.classList.contains('host-fs'))).toBe(false);
    expect(await html(v).evaluate((el) => el.style.getPropertyValue('--hi-t'))).toBe('');
  });
});

