// The page where a person adds their own API key (src/coach/keyPage.ts), opened from the one-time link /key gives in a chat app.
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { handleKeyPage } from '../src/coach/keyPage';
import { activeKey, createKeyToken, keyInfo, MAX_KEY_ATTEMPTS, markKeyError, peekKeyToken, saveKey } from '../src/coach/keys';
import type { KeyCheck } from '../src/coach/providers/anthropicKey';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

const SECRET = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i * 7 + 3)));
const KEY = 'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

async function setup(answer: KeyCheck = { ok: true }) {
  const { env } = createTestEnv();
  const ana = await signedInUser(env, 'ana@example.com');
  const checked: { key: string; model: string }[] = [];
  const deps = { db: env.DB, secret: SECRET, check: async (key: string, model: string) => (checked.push({ key, model }), answer) };
  const token = await createKeyToken(env.DB, ana.id);
  const get = (t = token) => handleKeyPage(new Request(`https://mcp.fitwell.test/settings/key?t=${encodeURIComponent(t)}`), deps);
  const post = (fields: Record<string, string>) => handleKeyPage(new Request('https://mcp.fitwell.test/settings/key', { method: 'POST', body: new URLSearchParams(fields) }), deps);
  return { env, ana, token, checked, get, post };
}

describe('opening the page', () => {
  it('shows the form for a good link, with the models, the costs and where the data goes, and holds nothing of any key', async () => {
    const s = await setup();
    const res = await s.get();
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('type="password"');
    expect(html).toContain('Automatic (recommended)');
    expect(html).toContain('about $2 to 5 a month');
    expect(html).toContain('sent to Anthropic under your own account');
    expect(html).toContain('spending limit');
    expect(html).toContain('does not pay for the API');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Frame-Options')).toBe('DENY');
  });

  it('shows the models as cards with their whole description and cost (a select cuts the text off on a phone), the first one chosen', async () => {
    const s = await setup();
    const html = await (await s.get()).text();
    expect(html).not.toContain('<select');
    expect(html.match(/<input type="radio" name="model"/g)).toHaveLength(3);
    expect(html).toMatch(/value="auto" checked/);
    expect(html).toContain('Claude Haiku for everyday messages, Claude Sonnet for photos and plans');
    expect(html).toContain('about $15 to 18 a month');
    expect(html).toContain('about $1 a month');
    // The key field is styled like the others (the page's styles name its type), and the form is spaced.
    const styled = await (await handleKeyPage(new Request('https://mcp.fitwell.test/settings/key?t=nonsense'), { db: s.env.DB, secret: SECRET })).text();
    expect(styled).toContain('input[type=password]');
    expect(styled).toContain('form.stack{display:grid;gap:16px}');
    // Only this form is spaced that way: the sign-in and consent forms keep their layout.
    expect(html).toContain('<form class="stack"');
    expect(styled).not.toContain('\nform{');
  });

  it('keeps the model they chose when the key is refused and the page is shown again', async () => {
    const s = await setup({ ok: false, reason: 'bad_key' });
    const html = await (await s.post({ t: s.token, key: KEY, model: 'claude-sonnet-5-5' })).text();
    expect(html).toMatch(/value="claude-sonnet-5-5" checked/);
    expect(html).not.toMatch(/value="auto" checked/);
  });

  it('says so for a link that is wrong, expired or used up, and shows no form', async () => {
    const s = await setup();
    for (const t of ['nonsense', '']) {
      const res = await s.get(t);
      expect(res.status).toBe(410);
      expect(await res.text()).not.toContain('<form');
    }
    const used = await s.post({ t: s.token, key: KEY, model: 'auto' });
    expect(used.status).toBe(200);
    const again = await s.get();
    expect(again.status).toBe(410);
    expect(await again.text()).toContain('Send /key in the chat for a new one');
  });

  it('shows only the last four characters of a key already saved', async () => {
    const s = await setup();
    await saveKey(s.env.DB, SECRET, s.ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    const html = await (await s.get()).text();
    expect(html).toContain('WXYZ');
    expect(html).not.toContain('abcdefghijkl');
    await markKeyError(s.env.DB, s.ana.id, 'no_credit');
    expect(await (await s.get()).text()).toContain('stopped working');
  });
});

describe('saving a key', () => {
  it('checks it with the chosen model, stores it encrypted, uses up the link, and shows only the last four characters', async () => {
    const s = await setup();
    const res = await s.post({ t: s.token, key: `  ${KEY}\n`, model: 'claude-sonnet-5-5' });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Your own key is on');
    expect(html).toContain('WXYZ');
    expect(html).not.toContain(KEY);
    // The check is made with the model's cheapest call, on the key as typed (without the spaces).
    expect(s.checked).toEqual([{ key: KEY, model: 'claude-sonnet-5-5' }]);
    expect(await keyInfo(s.env.DB, s.ana.id)).toEqual({ provider: 'anthropic', last4: 'WXYZ', model: 'claude-sonnet-5-5', lastError: null });
    expect((await activeKey(s.env.DB, SECRET, s.ana.id))?.apiKey).toBe(KEY);
    expect(await peekKeyToken(s.env.DB, s.token)).toBeNull();
  });

  it('saves the choice "automatic" under that name, and a new key replaces the old one and puts a failed one right', async () => {
    const s = await setup();
    await saveKey(s.env.DB, SECRET, s.ana.id, { provider: 'anthropic', apiKey: 'sk-ant-' + 'old-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-OLD1', model: 'claude-haiku-5-5' });
    await markKeyError(s.env.DB, s.ana.id, 'bad_key');
    expect((await s.post({ t: s.token, key: KEY, model: 'auto' })).status).toBe(200);
    expect(await keyInfo(s.env.DB, s.ana.id)).toEqual({ provider: 'anthropic', last4: 'WXYZ', model: 'auto', lastError: null });
    expect((await activeKey(s.env.DB, SECRET, s.ana.id))?.apiKey).toBe(KEY);
  });

  it('does not save a key Anthropic refuses, says why in words, and leaves the link good for another try', async () => {
    for (const [reason, words] of [
      ['bad_key', 'did not accept that key'],
      ['no_credit', 'no credit'],
      ['no_model', 'no access to the model'],
      ['rate_limited', 'too fast'],
      ['unavailable', 'could not reach Anthropic'],
    ] as const) {
      const s = await setup({ ok: false, reason });
      const res = await s.post({ t: s.token, key: KEY, model: 'auto' });
      expect(res.status, reason).toBe(400);
      const html = await res.text();
      expect(html, reason).toContain(words);
      expect(html, reason).not.toContain(KEY);
      expect(await keyInfo(s.env.DB, s.ana.id), reason).toBeNull();
      expect(await peekKeyToken(s.env.DB, s.token), reason).toBe(s.ana.id);
    }
  });

  it('does not call Anthropic at all for something that is not an Anthropic key, a model that is not on the list, or nothing', async () => {
    const s = await setup();
    const open = await s.post({ t: s.token, key: 'sk-proj-' + 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH', model: 'auto' });
    expect(open.status).toBe(400);
    expect(await open.text()).toContain('looks like a OpenAI key');
    expect((await s.post({ t: s.token, key: 'hunter2', model: 'auto' })).status).toBe(400);
    expect((await s.post({ t: s.token, key: KEY, model: 'gpt-5' })).status).toBe(400);
    expect((await s.post({ t: s.token, key: '', model: 'auto' })).status).toBe(400);
    expect((await s.post({ t: s.token, key: `sk-ant-${'a'.repeat(400)}`, model: 'auto' })).status).toBe(400);
    expect(s.checked).toEqual([]);
    expect(await keyInfo(s.env.DB, s.ana.id)).toBeNull();
  });

  it('gives a link a few tries and then closes it, whatever was sent', async () => {
    const s = await setup({ ok: false, reason: 'bad_key' });
    for (let i = 0; i < MAX_KEY_ATTEMPTS; i++) expect((await s.post({ t: s.token, key: KEY, model: 'auto' })).status).toBe(400);
    expect((await s.post({ t: s.token, key: KEY, model: 'auto' })).status).toBe(410);
    expect(s.checked).toHaveLength(MAX_KEY_ATTEMPTS);
    expect((await s.get()).status).toBe(410);
  });

  it('refuses a made-up link without calling anyone, and anything but GET and POST', async () => {
    const s = await setup();
    expect((await s.post({ t: 'made-up', key: KEY, model: 'auto' })).status).toBe(410);
    expect((await s.post({ key: KEY, model: 'auto' })).status).toBe(410);
    expect(s.checked).toEqual([]);
    const put = await handleKeyPage(new Request('https://mcp.fitwell.test/settings/key', { method: 'PUT' }), { db: s.env.DB, secret: SECRET });
    expect(put.status).toBe(405);
    const junk = await handleKeyPage(new Request('https://mcp.fitwell.test/settings/key', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: 'not a form' }), { db: s.env.DB, secret: SECRET });
    expect(junk.status).toBe(400);
  });

  it('puts the key on the link\'s own person, not on whoever else is named in the form', async () => {
    const s = await setup();
    const bo = await signedInUser(s.env, 'bo@example.com');
    await s.post({ t: s.token, key: KEY, model: 'auto', user_id: bo.id });
    expect(await keyInfo(s.env.DB, bo.id)).toBeNull();
    expect(await keyInfo(s.env.DB, s.ana.id)).not.toBeNull();
  });
});

describe('the route in the Worker', () => {
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const run = (env: Env, path = '/settings/key?t=x') => worker.fetch(new Request(`https://mcp.fitwell.test${path}`), env, ctx);

  it('is not there until the server has KEY_ENCRYPTION_KEY', async () => {
    const { env } = createTestEnv();
    expect((await run(env)).status).toBe(404);
  });

  it('answers once it has one, before anything needs a sign-in', async () => {
    const { env } = createTestEnv();
    const res = await run({ ...env, KEY_ENCRYPTION_KEY: SECRET } as Env);
    expect(res.status).toBe(410);
    expect(await res.text()).toContain('Link not valid');
  });
});
