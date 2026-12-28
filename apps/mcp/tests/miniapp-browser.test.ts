// The Mini App page in a real Chromium, against the real Worker: Telegram is the only thing faked (window.Telegram, as its script defines it).
// What is checked is what a person would see: their own data in the real Today view, the theme, and a refusal for data Telegram did not sign.
import { chromium, type Browser, type Page } from 'playwright';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signInitData } from '../src/app/telegramAuth';
import { signViewLink } from '../src/app/viewLink';
import { linkIdentity } from '../src/data/channels';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

const TOKEN = '123456:BROWSER-test-token';
const WA_SECRET = 'wa-browser-test-secret';
const WA_NUMBER = '4570001001';
let browser: Browser;
let server: Server;
let base = '';
let env: Env;
let pushDayId = '';

async function initData(userId: number, token = TOKEN) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId, first_name: 'X' }) };
  return new URLSearchParams({ ...fields, hash: await signInitData(fields, token) }).toString();
}

beforeAll(async () => {
  env = createTestEnv({ TELEGRAM_BOT_TOKEN: TOKEN, WHATSAPP_TOKEN: 't', WHATSAPP_APP_SECRET: WA_SECRET, WHATSAPP_PHONE_ID: '15550001111', WHATSAPP_VERIFY_TOKEN: 'v' } as Partial<Env>).env;
  const ana = await signedInUser(env, 'ana@example.com');
  const bo = await signedInUser(env, 'bo@example.com');
  await linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
  await linkIdentity(env.DB, bo.id, 'telegram', '1002', 'Bo');
  await linkIdentity(env.DB, ana.id, 'whatsapp', WA_NUMBER, 'Ana');
  await call(await connectAs(env, ana), 'set_goals', { kcal: 2000, protein_g: 140 });
  await call(await connectAs(env, bo), 'set_goals', { kcal: 2900, protein_g: 180 });
  await call(await connectAs(env, ana), 'save_workout_template', { name: 'Push day', exercises: [{ id: 'ex:Barbell_Bench_Press_-_Medium_Grip', sets: 3, reps: 5, weight_kg: 60 }] });
  pushDayId = (await env.DB.prepare("SELECT id FROM workout_templates WHERE name = 'Push day'").first<{ id: string }>())!.id;
  // The Worker behind a plain HTTP server: what Telegram's web view would reach.
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const r = await worker.fetch(new Request(`${base}${req.url}`, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body }), env, ctx);
    res.writeHead(r.status, Object.fromEntries(r.headers));
    res.end(Buffer.from(await r.arrayBuffer()));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  browser = await chromium.launch();
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise((resolve) => server?.close(resolve));
});

async function open(path: string, data: string | null, colorScheme: 'light' | 'dark' = 'light'): Promise<{ page: Page; problems: string[]; opened: () => Promise<unknown> }> {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  // Telegram's own script is replaced by an empty one: the page gets the object it would define.
  await context.route('https://telegram.org/**', (route) => route.fulfill({ contentType: 'text/javascript', body: '' }));
  await context.addInitScript(
    ({ data, scheme }) => {
      const g = globalThis as unknown as { Telegram: unknown; __opened?: string; __swipesOff?: boolean };
      g.Telegram = { WebApp: { initData: data ?? '', colorScheme: scheme, ready() {}, expand() {}, onEvent() {}, openLink(url: string) { g.__opened = url; }, disableVerticalSwipes() { (g as { __swipesOff?: boolean }).__swipesOff = true; } } };
    },
    { data, scheme: colorScheme },
  );
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(`${base}${path}`);
  return { page, problems, opened: () => page.evaluate(() => (globalThis as unknown as { __opened?: string }).__opened) };
}

const viewText = (page: Page) => page.frameLocator('#view').locator('body').innerText();

describe('the Mini App page', () => {
  it('shows the real Today view with the person\'s own data, in Telegram\'s theme, without breaking its own content policy', async () => {
    const { page, problems } = await open('/app/view?v=today', await initData(1001), 'dark');
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/2,000/);
    expect(await viewText(page)).not.toMatch(/2,900/);
    expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
    expect(await page.locator('#status').isHidden()).toBe(true);
    expect(problems.filter((p) => /content security policy|refused to/i.test(p))).toEqual([]);
    await page.context().close();
  }, 60_000);

  it('shows another person their own data, not the first person\'s', async () => {
    const { page } = await open('/app/view?v=today', await initData(1002));
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/2,900/);
    expect(await viewText(page)).not.toMatch(/2,000/);
    await page.context().close();
  }, 60_000);

  it('opens the dashboard too', async () => {
    const { page } = await open('/app/view?v=dashboard', await initData(1001));
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).not.toBe('');
    expect(await page.locator('#status').isHidden()).toBe(true);
    await page.context().close();
  }, 60_000);

  it('opens the weekly review too (the button under /week)', async () => {
    const { page, problems } = await open('/app/view?v=review', await initData(1001));
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).not.toBe('');
    expect(await page.locator('#status').isHidden()).toBe(true);
    expect(problems.filter((p) => /content security policy|refused to/i.test(p))).toEqual([]);
    await page.context().close();
  }, 60_000);

  it('refuses data Telegram did not sign, and a Telegram account that is not connected', async () => {
    const forged = await open('/app/view?v=today', await initData(1001, '999:other-bot'));
    await expect.poll(() => forged.page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/could not open this/);
    expect(await forged.page.locator('#view').isHidden()).toBe(true);
    await forged.page.context().close();
    const stranger = await open('/app/view?v=today', await initData(7777));
    await expect.poll(() => stranger.page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/could not open this/);
    await stranger.page.context().close();
  }, 60_000);

  it('shows nothing, and says to open it from Telegram, when it is not opened from Telegram', async () => {
    const { page } = await open('/app/view?v=today', null);
    await expect.poll(() => page.locator('#status').innerText()).toMatch(/Open this from the link in your Fitwell chat/);
    await page.context().close();
  }, 60_000);

  it('says so for a view that does not exist, and asks which exercise for lift', async () => {
    const unknown = await open('/app/view?v=crew', await initData(1001));
    await expect.poll(() => unknown.page.locator('#status').innerText()).toMatch(/does not exist/);
    await unknown.page.context().close();
    const lift = await open('/app/view?v=lift', await initData(1001));
    await expect.poll(() => lift.page.locator('#status').innerText()).toMatch(/Which exercise/);
    await lift.page.context().close();
  }, 60_000);
});

describe('the workout in the Mini App', () => {
  const frame = (page: Page) => page.frameLocator('#view');
  const workoutOf = async () => (await env.DB.prepare("SELECT exercises, finished_at FROM workouts WHERE name = 'Push day' ORDER BY created_at DESC").first<{ exercises: string; finished_at: number | null }>())!;

  it('plays the real workout player, full height, with the saved workout in it', async () => {
    const { page, problems } = await open(`/app/view?v=workout&template=${pushDayId}`, await initData(1001));
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/Push day/);
    expect(await viewText(page)).toMatch(/Barbell Bench Press/i);
    // The player's full screen layout: it fills the screen and scrolls inside, not as a tall page.
    await expect.poll(() => frame(page).locator('html.fullscreen').count(), { timeout: 10_000 }).toBe(1);
    expect(await page.locator('#view').evaluate((el) => el.getBoundingClientRect().height)).toBe(800);
    expect(await page.evaluate(() => (globalThis as unknown as { __swipesOff?: boolean }).__swipesOff)).toBe(true);
    // The host has no chat: nothing that would talk to one is offered, and the icon for full screen is not either (the frame already is).
    expect(await viewText(page)).not.toMatch(/Plan my next workout|in the chat|Ask your agent/);
    await frame(page).getByRole('button', { name: 'Edit workout' }).click();
    await expect.poll(() => viewText(page)).toContain('To change the plan, use Fitwell in Claude or ChatGPT.');
    expect(await viewText(page)).not.toMatch(/Ask your agent/);
    await frame(page).getByRole('button', { name: 'Done editing' }).click();
    expect(await frame(page).locator('.fs-icon').count()).toBe(1);
    expect(await frame(page).locator('.fs-icon').isHidden()).toBe(true);
    // The player's controls are not laid out under anything: no padding is added for a phone host (Telegram's own bar is outside the view).
    expect(await frame(page).locator('html.host-fs').count()).toBe(0);
    expect(problems.filter((p) => /content security policy|refused to/i.test(p))).toEqual([]);
    await page.context().close();
  }, 60_000);

  it('logs a set to the person\'s own workout through the page, with nothing sent to a chat', async () => {
    const { page, problems } = await open(`/app/view?v=workout&template=${pushDayId}`, await initData(1001));
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/Push day/);
    await frame(page).getByRole('button', { name: /^Start: /i }).click();
    await frame(page).getByRole('button', { name: /^Log set/i }).click();
    await expect.poll(async () => (JSON.parse((await workoutOf()).exercises) as { sets: { done?: boolean }[] }[])[0]!.sets.filter((s) => s.done).length, { timeout: 15_000 }).toBe(1);
    // It is Ana's workout, and nobody else has one.
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM workouts w JOIN users u ON u.id = w.user_id WHERE u.email = 'bo@example.com'").first<{ n: number }>())!.n).toBe(0);
    // (A 405 for the optional GET stream the MCP client tries is normal for every view.)
    expect(problems.filter((p) => /\b(401|403)\b|unauthori[sz]ed|forbidden|refused to/i.test(p))).toEqual([]);
    await page.context().close();
  }, 60_000);

  it('asks to choose a workout when the address names none or a bad one, and starts nothing', async () => {
    const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM workouts').first<{ n: number }>())!.n;
    for (const path of ['/app/view?v=workout', '/app/view?v=workout&template=nonsense', '/app/view?v=workout&program=2']) {
      const { page } = await open(path, await initData(1001));
      await expect.poll(() => page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/Choose a workout with \/workout/);
      expect(await page.locator('#view').isHidden()).toBe(true);
      await page.context().close();
    }
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM workouts').first<{ n: number }>())!.n).toBe(before);
  }, 60_000);

  it('cannot start someone else\'s saved workout', async () => {
    const { page } = await open(`/app/view?v=workout&template=${pushDayId}`, await initData(1002));
    await expect.poll(() => page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/No such|not found|saved workout|could not|did not work|exist/i);
    expect(await page.locator('#view').isHidden()).toBe(true);
    await page.context().close();
  }, 60_000);
});


describe('the page opened from a link in WhatsApp', () => {
  const frame = (page: Page) => page.frameLocator('#view');
  /** A browser with no Telegram at all: what a phone's browser is when WhatsApp opens the button's address. */
  async function openLink(path: string, pass: string | null, colorScheme: 'light' | 'dark' = 'light') {
    const context = await browser.newContext({ viewport: { width: 390, height: 800 }, colorScheme });
    const telegram: string[] = [];
    await context.route('https://telegram.org/**', (route) => (telegram.push(route.request().url()), route.abort()));
    const page = await context.newPage();
    const problems: string[] = [];
    page.on('console', (m) => m.type() === 'error' && !/telegram\.org|ERR_FAILED/.test(m.text()) && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto(`${base}${path}${pass ? `#link=${pass}` : ''}`);
    return { page, problems, telegram };
  }
  const pass = (externalId = WA_NUMBER, nowMs = Date.now()) => signViewLink({ channel: 'whatsapp', externalId }, WA_SECRET, nowMs);

  it('shows the person\'s own Today view in the browser\'s theme, asks nothing of Telegram, and keeps the pass off the address bar', async () => {
    const { page, problems, telegram } = await openLink('/app/view?v=today', await pass(), 'dark');
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/2,000/);
    expect(await viewText(page)).not.toMatch(/2,900/);
    expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
    expect(telegram).toEqual([]);
    expect(page.url()).toBe(`${base}/app/view?v=today`);
    expect(problems.filter((p) => /content security policy|refused to/i.test(p))).toEqual([]);
    // A reload in the same tab still works: the pass is kept for the tab.
    await page.reload();
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/2,000/);
    await page.context().close();
  }, 60_000);

  it('plays the workout player full height, with no chat behind it', async () => {
    const { page } = await openLink(`/app/view?v=workout&template=${pushDayId}`, await pass());
    await expect.poll(() => viewText(page).catch(() => ''), { timeout: 20_000 }).toMatch(/Push day/);
    await expect.poll(() => frame(page).locator('html.fullscreen').count(), { timeout: 10_000 }).toBe(1);
    expect(await viewText(page)).not.toMatch(/Plan my next workout|in the chat|Ask your agent/);
    await page.context().close();
  }, 60_000);

  it('says the link has run out, and shows nothing, for an old pass, one for a number that is not connected, or a forged one', async () => {
    const old = await openLink('/app/view?v=today', await pass(WA_NUMBER, Date.now() - 4 * 3600 * 1000));
    await expect.poll(() => old.page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/link has run out/);
    expect(await old.page.locator('#view').isHidden()).toBe(true);
    await old.page.context().close();
    const stranger = await openLink('/app/view?v=today', await pass('4579999999'));
    await expect.poll(() => stranger.page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/link has run out/);
    await stranger.page.context().close();
    const forged = await openLink('/app/view?v=today', `${(await pass()).split('.')[0]}.AAAA`);
    await expect.poll(() => forged.page.locator('#status').innerText(), { timeout: 20_000 }).toMatch(/link has run out/);
    await forged.page.context().close();
  }, 60_000);

  it('says to open it from the chat when there is no pass at all', async () => {
    const { page } = await openLink('/app/view?v=today', null);
    await expect.poll(() => page.locator('#status').innerText()).toMatch(/Open this from the link in your Fitwell chat/);
    await page.context().close();
  }, 60_000);
});
