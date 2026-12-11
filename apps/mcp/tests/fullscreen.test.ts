// The "Full screen" button of the views (ui/shared/fullscreen.ts), in a real Chromium: shown only where the host offers full screen, follows the host's
// answer, and leaves a host that cannot do it exactly as it was.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import coachHtml from '../src/ui/generated/coach';
import crewHtml from '../src/ui/generated/crew';
import dashboardHtml from '../src/ui/generated/dashboard';
import exerciseHtml from '../src/ui/generated/exercise';
import foodHtml from '../src/ui/generated/food';
import liftHtml from '../src/ui/generated/lift';
import mealplanHtml from '../src/ui/generated/mealplan';
import reviewHtml from '../src/ui/generated/review';
import shoppingHtml from '../src/ui/generated/shopping';
import todayHtml from '../src/ui/generated/today';
import { closeAll, launch, openView } from './support/viewHost';

beforeAll(launch, 60_000);
afterAll(closeAll);

const VIEWS: Record<string, string> = { dashboard: dashboardHtml, review: reviewHtml, today: todayHtml, mealplan: mealplanHtml, lift: liftHtml, exercise: exerciseHtml, shopping: shoppingHtml, food: foodHtml, coach: coachHtml, crew: crewHtml };
const empty = { content: [], structuredContent: {} };
const FULL = { availableDisplayModes: ['inline', 'fullscreen'] };

describe('every view that has the button', () => {
  for (const [name, html] of Object.entries(VIEWS)) {
    it(`${name}: says it can be shown full screen, and adds nothing on a host that cannot`, async () => {
      const v = await openView(html, empty);
      await v.frame.locator('body').waitFor();
      await v.page.waitForTimeout(300);
      expect(v.appCapabilities()?.availableDisplayModes).toEqual(['inline', 'fullscreen']);
      // The host did not offer full screen: the row is there but hidden, so nothing shows and nothing moves.
      expect(await v.frame.locator('.fs-row').isHidden()).toBe(true);
      expect(await v.frame.getByRole('button', { name: /full screen/i }).count()).toBe(0);
    }, 30_000);
  }

  for (const [name, html] of Object.entries(VIEWS)) {
    it(`${name}: shows the button where the host offers full screen`, async () => {
      const v = await openView(html, empty, { hostContext: FULL });
      await expect.poll(() => v.frame.getByRole('button', { name: 'Show this full screen' }).isVisible(), { timeout: 15_000 }).toBe(true);
    }, 30_000);
  }
});

describe('the button', () => {
  const open = (o: Parameters<typeof openView>[2] = {}) => openView(dashboardHtml, empty, { hostContext: FULL, ...o });
  const enter = (v: Awaited<ReturnType<typeof open>>) => v.frame.getByRole('button', { name: 'Show this full screen' });
  const leave = (v: Awaited<ReturnType<typeof open>>) => v.frame.getByRole('button', { name: 'Exit full screen' });

  it('asks the host for full screen, and for the page back when pressed again', async () => {
    const v = await open();
    await enter(v).click();
    await expect.poll(() => leave(v).isVisible()).toBe(true);
    expect(v.displayRequests).toEqual(['fullscreen']);
    await leave(v).click();
    await expect.poll(() => enter(v).isVisible()).toBe(true);
    expect(v.displayRequests).toEqual(['fullscreen', 'inline']);
  }, 30_000);

  it('follows what the host did, not what was asked: a host that stays inline leaves the button as it was', async () => {
    const v = await open({ displayModeAnswer: () => 'inline' });
    await enter(v).click();
    await expect.poll(() => v.displayRequests.length).toBe(1);
    await v.page.waitForTimeout(300);
    expect(await enter(v).isVisible()).toBe(true);
    expect(await leave(v).count()).toBe(0);
  }, 30_000);

  it('is not shown by a host that offers only the inline mode', async () => {
    const v = await open({ hostContext: { availableDisplayModes: ['inline'] } });
    await v.frame.locator('body').waitFor();
    await v.page.waitForTimeout(300);
    expect(await v.frame.locator('.fs-row').isHidden()).toBe(true);
  }, 30_000);

  it('notices when the host changes the mode itself (its own button, a swipe down)', async () => {
    const v = await open();
    await enter(v).waitFor();
    await v.page.evaluate((m) => (globalThis as unknown as { window: { __send(x: unknown): void } }).window.__send(m), { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { displayMode: 'fullscreen' } });
    await expect.poll(() => leave(v).isVisible()).toBe(true);
    await v.page.evaluate((m) => (globalThis as unknown as { window: { __send(x: unknown): void } }).window.__send(m), { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { displayMode: 'inline' } });
    await expect.poll(() => enter(v).isVisible()).toBe(true);
  }, 30_000);

  it('does not take over the view\'s own handling of the host: the theme still follows the host', async () => {
    const v = await open();
    await enter(v).waitFor();
    await v.page.evaluate((m) => (globalThis as unknown as { window: { __send(x: unknown): void } }).window.__send(m), { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: 'dark' } });
    await expect.poll(() => v.frame.locator('html').getAttribute('data-theme')).toBe('dark');
  }, 30_000);
});

describe('keeping clear of the host\'s own controls in full screen', () => {
  const PHONE = { availableDisplayModes: ['inline', 'fullscreen'], platform: 'mobile' };
  const open = (hostContext: Record<string, unknown>) => openView(dashboardHtml, empty, { hostContext });
  const send = (v: Awaited<ReturnType<typeof open>>, params: Record<string, unknown>) => v.page.evaluate((m) => (globalThis as unknown as { window: { __send(x: unknown): void } }).window.__send(m), { jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params });
  const padding = (v: Awaited<ReturnType<typeof open>>) => v.frame.locator('body').evaluate((el) => {
      const cs = (globalThis as unknown as { getComputedStyle(e: Element): { paddingTop: string; paddingBottom: string } }).getComputedStyle(el);
      return { top: cs.paddingTop, bottom: cs.paddingBottom };
    });

  it('pads the page by the insets the host reports, only while the view is full screen', async () => {
    const v = await open(PHONE);
    await v.frame.locator('body').waitFor();
    expect((await padding(v)).top).toBe('0px');
    await send(v, { displayMode: 'fullscreen', safeAreaInsets: { top: 110, right: 0, bottom: 90, left: 0 } });
    await expect.poll(async () => (await padding(v)).top).toBe('110px');
    expect((await padding(v)).bottom).toBe('90px');
    await send(v, { displayMode: 'inline' });
    await expect.poll(async () => (await padding(v)).top).toBe('0px');
    expect((await padding(v)).bottom).toBe('0px');
  }, 30_000);

  it('a phone that reports nothing gets the default, and a frame that is not a phone gets none', async () => {
    const phone = await open(PHONE);
    await phone.frame.locator('body').waitFor();
    await send(phone, { displayMode: 'fullscreen' });
    await expect.poll(async () => (await padding(phone)).top).toBe('104px');
    expect((await padding(phone)).bottom).toBe('96px');
    const desk = await open(FULL);
    await desk.frame.locator('body').waitFor();
    await send(desk, { displayMode: 'fullscreen' });
    await desk.page.waitForTimeout(300);
    expect((await padding(desk)).top).toBe('0px');
  }, 30_000);
});

