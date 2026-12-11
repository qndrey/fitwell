// The Mini App page in a real Chromium, against the real Worker: Telegram is the only thing faked (window.Telegram, as its script defines it).
// What is checked is what a person would see: their own data in the real Today view, the theme, and a refusal for data Telegram did not sign.
import { chromium, type Browser, type Page } from 'playwright';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signInitData } from '../src/app/telegramAuth';
import { linkIdentity } from '../src/data/channels';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

const TOKEN = '123456:BROWSER-test-token';
let browser: Browser;
let server: Server;
let base = '';
let env: Env;

async function initData(userId: number, token = TOKEN) {
  const fields = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: userId, first_name: 'X' }) };
  return new URLSearchParams({ ...fields, hash: await signInitData(fields, token) }).toString();
}

beforeAll(async () => {
  env = createTestEnv({ TELEGRAM_BOT_TOKEN: TOKEN } as Partial<Env>).env;
  const ana = await signedInUser(env, 'ana@example.com');
  const bo = await signedInUser(env, 'bo@example.com');
  await linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
  await linkIdentity(env.DB, bo.id, 'telegram', '1002', 'Bo');
  await call(await connectAs(env, ana), 'set_goals', { kcal: 2000, protein_g: 140 });
  await call(await connectAs(env, bo), 'set_goals', { kcal: 2900, protein_g: 180 });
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
      const g = globalThis as unknown as { Telegram: unknown; __opened?: string };
      g.Telegram = { WebApp: { initData: data ?? '', colorScheme: scheme, ready() {}, expand() {}, onEvent() {}, openLink(url: string) { g.__opened = url; } } };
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
    await expect.poll(() => page.locator('#status').innerText()).toMatch(/Open this from the Fitwell chat/);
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
