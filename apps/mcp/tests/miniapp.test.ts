// The Telegram Mini App (T7): what Telegram signed, who may use /app/mcp and what they can reach there, the buttons, and open_view.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MINI_APP_TOOLS, MINI_APP_VIEWS } from '../src/app/views';
import { MAX_AUTH_AGE_S, signInitData, verifyInitData } from '../src/app/telegramAuth';
import { signViewLink, VIEW_LINK_TTL_S, verifyViewLink, withPass } from '../src/app/viewLink';
import { renderReply, viewUrl } from '../src/channels/telegram/render';
import { MAX_VIEW_BUTTONS, toolboxFor } from '../src/coach/tools';
import { cachedOff } from '../src/data/offCache';
import { linkIdentity, unlinkIdentity } from '../src/data/channels';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';
import { call, connectAs, offlineOff, signedInUser } from './support/mcp';

const TOKEN = '123456:TEST-bot-token';
const NOW = 1_800_000_000_000;

/** initData the way Telegram builds it: the fields, and a hash over them made with the bot token. */
async function initDataFor(user: object, opts: { token?: string; authDate?: number; extra?: Record<string, string> } = {}): Promise<string> {
  const fields: Record<string, string> = { auth_date: String(opts.authDate ?? Math.floor(NOW / 1000)), query_id: 'AAH', user: JSON.stringify(user), ...opts.extra };
  const hash = await signInitData(fields, opts.token ?? TOKEN);
  return new URLSearchParams({ ...fields, hash }).toString();
}

describe('what Telegram signed', () => {
  it('names the Telegram account behind a correctly signed initData', async () => {
    expect(await verifyInitData(await initDataFor({ id: 1001, first_name: 'Ana' }), TOKEN, NOW)).toEqual({ id: '1001', firstName: 'Ana' });
  });

  it('computes the hash exactly as Telegram documents it (checked against Node\'s own crypto)', async () => {
    // secret = HMAC_SHA256(key "WebAppData", message bot token); hash = HMAC_SHA256(key secret, message "k=v" lines sorted by key).
    const fields = { user: '{"id":1001,"first_name":"Ana"}', auth_date: '1700000000', query_id: 'AAH' };
    const secret = createHmac('sha256', 'WebAppData').update(TOKEN).digest();
    const expected = createHmac('sha256', secret).update('auth_date=1700000000\nquery_id=AAH\nuser={"id":1001,"first_name":"Ana"}').digest('hex');
    expect(await signInitData(fields, TOKEN)).toBe(expected);
    expect(await signInitData({ auth_date: '1', user: 'x' }, TOKEN)).toBe(await signInitData({ user: 'x', auth_date: '1' }, TOKEN));
  });

  it('refuses data signed with another token, altered after signing, or without a hash', async () => {
    const good = await initDataFor({ id: 1001 });
    expect(await verifyInitData(await initDataFor({ id: 1001 }, { token: '999:other' }), TOKEN, NOW)).toBeNull();
    // Someone swaps the user id for another person's and keeps the hash.
    expect(await verifyInitData(good.replace('%22id%22%3A1001', '%22id%22%3A2002'), TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(good.replace(/&hash=[0-9a-f]+/, ''), TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(`${good.replace(/hash=[0-9a-f]+/, 'hash=zz')}`, TOKEN, NOW)).toBeNull();
    expect(await verifyInitData('', TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(good, '', NOW)).toBeNull();
  });

  it('refuses data that is too old or from the future, and accepts a day-old one', async () => {
    const at = (offsetS: number) => initDataFor({ id: 1001 }, { authDate: Math.floor(NOW / 1000) - offsetS });
    expect(await verifyInitData(await at(MAX_AUTH_AGE_S - 5), TOKEN, NOW)).not.toBeNull();
    expect(await verifyInitData(await at(MAX_AUTH_AGE_S + 5), TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(await at(-3600), TOKEN, NOW)).toBeNull();
  });

  it('refuses a bot, a missing user and a user that is not a plain id', async () => {
    expect(await verifyInitData(await initDataFor({ id: 1001, is_bot: true }), TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(await initDataFor({ first_name: 'No id' }), TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(await initDataFor({ id: '1001' }), TOKEN, NOW)).toBeNull();
    expect(await verifyInitData(await initDataFor({ id: 1.5 }), TOKEN, NOW)).toBeNull();
  });
});

const request = (path: string, init: RequestInit = {}) => new Request(`https://mcp.fitwell.test${path}`, init);
const fetchWorker = (env: Env) => (input: RequestInfo | URL, init?: RequestInit) => worker.fetch(new Request(input, init), env, ctx);

/** A Mini App session: an MCP client at /app/mcp with the given initData, as the page makes it. */
async function sessionFor(env: Env, initData: string) {
  const client = new Client({ name: 'miniapp-test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL('https://mcp.fitwell.test/app/mcp'), { fetch: fetchWorker(env), requestInit: { headers: { Authorization: `tma ${initData}` } } }));
  return client;
}

async function world() {
  const { env } = createTestEnv({ TELEGRAM_BOT_TOKEN: TOKEN } as Partial<Env>);
  const ana = await signedInUser(env, 'ana@example.com');
  const bo = await signedInUser(env, 'bo@example.com');
  await linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
  await linkIdentity(env.DB, bo.id, 'telegram', '1002', 'Bo');
  return { env, ana, bo };
}

describe('the page', () => {
  it('does not exist until the bot is set up', async () => {
    const { env } = createTestEnv();
    expect((await worker.fetch(request('/app/view?v=dashboard'), env, ctx)).status).toBe(404);
  });

  it('is our own page with a strict content policy, and nothing is cached', async () => {
    const { env } = await world();
    const res = await worker.fetch(request('/app/view?v=dashboard'), env, ctx);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('https://telegram.org/js/telegram-web-app.js');
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("script-src 'unsafe-inline' https://telegram.org");
    expect(csp).toContain("base-uri 'none'");
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await worker.fetch(request('/app/view', { method: 'POST' }), env, ctx)).status).toBe(405);
  });
});

describe('the person\'s data for the page', () => {
  it('refuses a request without proof, with a forged hash, with a stale one, or for a Telegram account that is not connected', async () => {
    const { env } = await world();
    const post = (auth?: string) => worker.fetch(request('/app/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(auth ? { Authorization: auth } : {}) }, body: '{}' }), env, ctx);
    expect((await post()).status).toBe(401);
    expect((await post('tma nonsense')).status).toBe(401);
    expect((await post(`Bearer ${await initDataFor({ id: 1001 }, { authDate: Math.floor(Date.now() / 1000) })}`)).status).toBe(401);
    expect((await post(`tma ${await initDataFor({ id: 1001 }, { token: '1:wrong', authDate: Math.floor(Date.now() / 1000) })}`)).status).toBe(401);
    expect((await post(`tma ${await initDataFor({ id: 1001 }, { authDate: Math.floor(Date.now() / 1000) - MAX_AUTH_AGE_S - 60 })}`)).status).toBe(401);
    const stranger = await post(`tma ${await initDataFor({ id: 9999 }, { authDate: Math.floor(Date.now() / 1000) })}`);
    expect(stranger.status).toBe(403);
  });

  it('is reachable by a connected person, and offers only the views\' own tools', async () => {
    const { env } = await world();
    const client = await sessionFor(env, await initDataFor({ id: 1001 }, { authDate: Math.floor(Date.now() / 1000) }));
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names.length).toBeGreaterThan(8);
    for (const n of names) expect(MINI_APP_TOOLS.has(n), n).toBe(true);
    for (const n of ['show_dashboard', 'show_today', 'get_today_data', 'today_quick_add']) expect(names, n).toContain(n);
    // Nothing that could change an account, share, send or delete is there.
    for (const n of ['delete_my_account', 'delete_item', 'log_food', 'update_profile', 'send_to_friend', 'export_my_data', 'connect_chat_app', 'import_recipe']) expect(names, n).not.toContain(n);
  });

  it('cannot call a tool that is not offered', async () => {
    const { env } = await world();
    const client = await sessionFor(env, await initDataFor({ id: 1001 }, { authDate: Math.floor(Date.now() / 1000) }));
    const res = await client.callTool({ name: 'delete_my_account', arguments: {} }).catch((e: Error) => ({ isError: true, content: [{ text: e.message }] }));
    expect(res.isError).toBe(true);
    expect(JSON.stringify(res)).toMatch(/not found|unknown|disabled|not available/i);
  });

  it('serves the view pages, and each person only their own data', async () => {
    const { env, ana, bo } = await world();
    await call(await connectAs(env, ana), 'set_goals', { kcal: 2000, protein_g: 140 });
    await call(await connectAs(env, bo), 'set_goals', { kcal: 2900 });
    const now = Math.floor(Date.now() / 1000);
    const forAna = await sessionFor(env, await initDataFor({ id: 1001 }, { authDate: now }));
    const forBo = await sessionFor(env, await initDataFor({ id: 1002 }, { authDate: now }));
    const page = await forAna.readResource({ uri: MINI_APP_VIEWS.today.uri });
    expect((page.contents[0] as { text: string }).text).toContain('<html');
    const goal = async (c: Client) => ((await c.callTool({ name: 'show_today', arguments: {} })).structuredContent as { today: { goals: { kcal: number } } }).today.goals.kcal;
    expect(await goal(forAna)).toBe(2000);
    expect(await goal(forBo)).toBe(2900);
  });

  it('knows every tool in the view table', async () => {
    const { env, ana } = await world();
    const all = new Set((await (await connectAs(env, ana)).listTools()).tools.map((t) => t.name));
    for (const n of MINI_APP_TOOLS) expect(all.has(n), `${n} is a real tool`).toBe(true);
  });
});

describe('the buttons', () => {
  const URL_ = 'https://mcp.fitwell.test';

  it('open the Mini App on the view, one to a row, under the last part of the text', () => {
    const out = renderReply({ type: 'text', text: 'You are at 1,200 of 2,000 kcal.', views: [{ view: 'today' }, { view: 'dashboard' }] }, URL_);
    expect(out).toHaveLength(1);
    expect(out[0]!.markup).toEqual({ inline_keyboard: [[{ text: 'Today', web_app: { url: `${URL_}/app/view?v=today` } }], [{ text: 'Dashboard', web_app: { url: `${URL_}/app/view?v=dashboard` } }]] });
  });

  it('carry the exercise of the lift view, encoded', () => {
    expect(viewUrl(URL_, { view: 'lift', query: 'bench press & dips' })).toBe(`${URL_}/app/view?v=lift&q=bench%20press%20%26%20dips`);
    const [m] = renderReply({ type: 'text', text: 'Up 5 kg.', views: [{ view: 'lift', query: 'squat' }] }, URL_);
    expect(m!.markup!.inline_keyboard[0]![0]!.text).toBe('Lift progress: squat');
  });

  it('are left out where there is no page address, and a button alone still has words', () => {
    expect(renderReply({ type: 'text', text: 'Hi.', views: [{ view: 'today' }] })[0]!.markup).toBeUndefined();
    expect(renderReply({ type: 'text', text: '', views: [{ view: 'today' }] }, URL_)[0]).toMatchObject({ text: 'Here you go.' });
  });
});

describe('open_view for the coach', () => {
  const setup = async (views: boolean) => {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'coach@example.com');
    return toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} }, { views });
  };

  it('exists only where the app can open a view', async () => {
    expect((await setup(false)).tools.map((t) => t.name)).not.toContain('open_view');
    const box = await setup(true);
    const names = box.tools.map((t) => t.name);
    expect(names).toContain('open_view');
    expect(names).toEqual([...names].sort());
    expect(box.tools.find((t) => t.name === 'open_view')!.needsConfirmation).toBe(false);
    expect(await (await setup(false)).run('open_view', { view: 'today' })).toMatchObject({ isError: true });
  });

  it('records the views asked for, once each, and hands them over once', async () => {
    const box = await setup(true);
    await box.run('open_view', { view: 'today' });
    await box.run('open_view', { view: 'today' });
    await box.run('open_view', { view: 'lift', exercise: ' bench press ' });
    expect(box.takeViews()).toEqual([{ view: 'today' }, { view: 'lift', query: 'bench press' }]);
    expect(box.takeViews()).toEqual([]);
  });

  it('refuses a view that does not exist, a lift without an exercise, and too many buttons', async () => {
    const box = await setup(true);
    expect(await box.run('open_view', { view: 'crew' })).toMatchObject({ isError: true });
    expect(await box.run('open_view', { view: 'lift' })).toMatchObject({ isError: true });
    for (const v of ['today', 'dashboard', 'review']) await box.run('open_view', { view: v });
    expect(await box.run('open_view', { view: 'muscles' })).toMatchObject({ isError: true, text: expect.stringContaining(String(MAX_VIEW_BUTTONS)) });
    expect(box.takeViews()).toHaveLength(MAX_VIEW_BUTTONS);
  });
});

describe('links from WhatsApp', () => {
  const SECRET = 'wa-app-secret-for-tests';
  const WA = { WHATSAPP_TOKEN: 't', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_PHONE_ID: '15550001111', WHATSAPP_VERIFY_TOKEN: 'v' } as Partial<Env>;
  const NUMBER = '4570001001';
  const bearer = (pass: string) => `link ${pass}`;
  async function waWorld() {
    const { env } = createTestEnv(WA);
    const ana = await signedInUser(env, 'ana@example.com');
    await linkIdentity(env.DB, ana.id, 'whatsapp', NUMBER, 'Ana');
    return { env, ana };
  }
  const connectWith = async (env: Env, authorization: string) => {
    const client = new Client({ name: 'wa-link-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL('https://mcp.fitwell.test/app/mcp'), { fetch: fetchWorker(env), requestInit: { headers: { Authorization: authorization } } }));
    return client;
  };

  it('signs a pass that names the number, and takes back one that was changed, signed with another secret, run out or malformed', async () => {
    const pass = await signViewLink({ channel: 'whatsapp', externalId: NUMBER }, SECRET, NOW);
    expect(await verifyViewLink(pass, SECRET, NOW + 1000)).toEqual({ channel: 'whatsapp', externalId: NUMBER });
    expect(await verifyViewLink(pass, 'another-secret', NOW)).toBeNull();
    // Someone swaps the number for another and keeps the signature.
    const [body, sig] = pass.split('.');
    const other = btoa(JSON.stringify({ c: 'whatsapp', x: '4579999999', e: Math.floor(NOW / 1000) + 3600 })).replace(/=+$/, '');
    expect(await verifyViewLink(`${other}.${sig}`, SECRET, NOW)).toBeNull();
    expect(await verifyViewLink(`${body}.${sig}x`, SECRET, NOW)).toBeNull();
    expect(await verifyViewLink(`${body}.${sig}.more`, SECRET, NOW)).toBeNull();
    for (const bad of ['', 'nonsense', '.', 'a.b', 'x'.repeat(600)]) expect(await verifyViewLink(bad, SECRET, NOW), bad).toBeNull();
    expect(await verifyViewLink(pass, '', NOW)).toBeNull();
    // It works for the time promised and not a second more.
    expect(await verifyViewLink(pass, SECRET, NOW + (VIEW_LINK_TTL_S - 5) * 1000)).not.toBeNull();
    expect(await verifyViewLink(pass, SECRET, NOW + (VIEW_LINK_TTL_S + 5) * 1000)).toBeNull();
  });

  it('puts the pass after the "#", where the browser never sends it to a server', async () => {
    const pass = await signViewLink({ channel: 'whatsapp', externalId: NUMBER }, SECRET);
    const url = new URL(withPass('https://mcp.fitwell.test/app/view?v=dashboard', pass));
    expect(url.search).toBe('?v=dashboard');
    expect(url.hash).toBe(`#link=${pass}`);
    expect(pass).toMatch(/^[\w-]+\.[\w-]+$/);
  });

  it('serves the page, without Telegram\'s script written for it, once WhatsApp is set up', async () => {
    const { env } = await waWorld();
    const res = await worker.fetch(request('/app/view?v=dashboard'), env, ctx);
    expect(res.status).toBe(200);
    // The script is written only when there is no pass in the address, so a person from WhatsApp loads nothing from Telegram.
    expect(await res.text()).toContain('/[#&]link=/.test(location.hash)');
  });

  it('gives a connected number its own data, and nothing to a pass for a number that is not connected', async () => {
    const { env } = await waWorld();
    const pass = await signViewLink({ channel: 'whatsapp', externalId: NUMBER }, SECRET);
    const names = (await (await connectWith(env, bearer(pass))).listTools()).tools.map((t) => t.name);
    expect(names).toContain('show_dashboard');
    for (const n of ['delete_my_account', 'log_food', 'update_profile', 'export_my_data']) expect(names, n).not.toContain(n);
    const stranger = await signViewLink({ channel: 'whatsapp', externalId: '4579999999' }, SECRET);
    await expect(connectWith(env, bearer(stranger))).rejects.toThrow();
  });

  it('stops working the moment the number is disconnected', async () => {
    const { env, ana } = await waWorld();
    const pass = await signViewLink({ channel: 'whatsapp', externalId: NUMBER }, SECRET);
    await connectWith(env, bearer(pass));
    await unlinkIdentity(env.DB, ana.id, 'whatsapp');
    await expect(connectWith(env, bearer(pass))).rejects.toThrow();
  });

  it('is not a way in for Telegram, or for a pass signed with the wrong secret', async () => {
    const { env } = await waWorld();
    const post = (auth: string) => worker.fetch(request('/app/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', Authorization: auth }, body: '{}' }), env, ctx);
    expect((await post(bearer(await signViewLink({ channel: 'whatsapp', externalId: NUMBER }, 'not-the-secret')))).status).toBe(401);
    expect((await post(`tma ${NUMBER}`)).status).toBe(401);
    expect((await post('link ')).status).toBe(401);
    // A Telegram account with the same digits is another account: the pass looks only among WhatsApp numbers.
    const { env: env2 } = createTestEnv({ ...WA, TELEGRAM_BOT_TOKEN: TOKEN } as Partial<Env>);
    const bo = await signedInUser(env2, 'bo@example.com');
    await linkIdentity(env2.DB, bo.id, 'telegram', NUMBER, 'Bo');
    await expect(connectWith(env2, bearer(await signViewLink({ channel: 'whatsapp', externalId: NUMBER }, SECRET)))).rejects.toThrow();
  });
});
