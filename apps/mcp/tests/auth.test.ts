// The whole sign-in as Claude does it: register the client, /authorize, email code or link, token, MCP call.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mail } from '../src/auth/mailer';
import { findUserByEmail, inviteUser } from '../src/data/users';
import { PAGE_PICTURES } from '../src/auth/pagePictures';
import { MAX_NEW_ACCOUNTS_PER_DAY } from '../src/auth/login';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';

const ORIGIN = 'https://mcp.fitwell.test';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';

let env: Env;
let sent: Mail[];
beforeEach(async () => {
  ({ env, sent } = createTestEnv());
  await inviteUser(env.DB, 'ana@example.com');
});

const b64url = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** One browser: keeps cookies between requests, like the sign-in window Claude opens. */
function browser(ip = '203.0.113.7') {
  const jar = new Map<string, string>();
  return async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    if (jar.size) headers.set('Cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    headers.set('cf-connecting-ip', ip);
    const res = await worker.fetch(new Request(ORIGIN + path, { ...init, headers, redirect: 'manual' }), env, ctx);
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(';');
      const i = pair!.indexOf('=');
      jar.set(pair!.slice(0, i), pair!.slice(i + 1));
    }
    return res;
  };
}

const form = (fields: Record<string, string>) => ({ method: 'POST', body: new URLSearchParams(fields), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
const hidden = (html: string, name: string) => html.match(new RegExp(`name="${name}" value="([^"]+)"`))?.[1] ?? '';

async function registerClient() {
  const res = await worker.fetch(
    new Request(`${ORIGIN}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' }) }),
    env,
    ctx,
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

/** Opens /authorize like Claude would; returns the browser, the page and the PKCE verifier. */
async function startSignIn(clientId: string, b = browser()) {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, scope: 'fitwell', state: 'st8', code_challenge: challenge, code_challenge_method: 'S256', resource: `${ORIGIN}/mcp` });
  const res = await b(`/authorize?${q}`);
  const html = await res.text();
  return { b, verifier, html, status: res.status, csp: res.headers.get('content-security-policy') ?? '', frame: res.headers.get('x-frame-options') };
}

async function exchange(clientId: string, redirectTo: string, verifier: string) {
  const url = new URL(redirectTo);
  expect(url.origin + url.pathname).toBe(REDIRECT);
  expect(url.searchParams.get('state')).toBe('st8');
  const res = await worker.fetch(
    new Request(`${ORIGIN}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: url.searchParams.get('code')!, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier, resource: `${ORIGIN}/mcp` }),
    }),
    env,
    ctx,
  );
  expect(res.status).toBe(200);
  return (await res.json()) as { access_token: string; refresh_token: string; scope: string };
}

async function mcpAs(token: string) {
  const client = new Client({ name: 'claude-test', version: '1.0.0' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      fetch: (input, init) => {
        const req = new Request(input, init);
        req.headers.set('Authorization', `Bearer ${token}`);
        return worker.fetch(req, env, ctx);
      },
    }),
  );
  return client;
}

const codeIn = (mail: Mail) => mail.text.match(/code is (\d{6})/)![1]!;
const linkIn = (mail: Mail) => new URL(mail.text.match(/https:\/\/\S+\/authorize\/link\S+/)![0]);

describe('email sign-in', () => {
  it('signs an invited person in with the emailed code, and the token works for MCP', async () => {
    const clientId = await registerClient();
    const { b, verifier, html, status, csp, frame } = await startSignIn(clientId);
    expect(status).toBe(200);
    expect(html).toContain('Claude');
    expect(html).toContain('claude.ai'); // where access goes
    expect(csp).toContain("frame-ancestors 'none'");
    expect(frame).toBe('DENY');

    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'Ana@Example.com ', consent: 'yes' }))).text();
    expect(page).toContain('Check your email');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('ana@example.com');

    const done = await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: codeIn(sent[0]!) }));
    expect(done.status).toBe(302);
    const tokens = await exchange(clientId, done.headers.get('Location')!, verifier);
    expect(tokens.scope).toBe('fitwell');

    const client = await mcpAs(tokens.access_token);
    const res = await client.callTool({ name: 'get_profile', arguments: {} });
    expect((res.structuredContent as { email: string }).email).toBe('ana@example.com');
    const user = await findUserByEmail(env.DB, 'ana@example.com');
    expect(user).toMatchObject({ status: 'active' });
    expect(user!.consented_at).toBeGreaterThan(0);
  });

  it('finishes in the waiting window when the link is opened in the same browser', async () => {
    const clientId = await registerClient();
    const { b, verifier, html } = await startSignIn(clientId);
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).text();
    const poll = () => b('/authorize', form({ step: 'poll', handle: hidden(page, 'handle'), login: hidden(page, 'login') })).then((r) => r.json() as Promise<{ waiting?: boolean; redirectTo?: string }>);

    expect(await poll()).toEqual({ waiting: true });
    const link = linkIn(sent[0]!);
    const opened = await b(link.pathname + link.search); // a second tab of the same browser
    expect(await opened.text()).toContain('You are signed in');
    const { redirectTo } = await poll();
    await exchange(clientId, redirectTo!, verifier);
  });

  it('ignores the link in any other browser (someone else started the sign-in with your address)', async () => {
    const clientId = await registerClient();
    // The attacker starts a sign-in with Ana's address in their own browser...
    const { b: attacker, html } = await startSignIn(clientId, browser('198.51.100.66'));
    const page = await (await attacker('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).text();
    // ...Ana gets the email and clicks the link in her own browser.
    const link = linkIn(sent[0]!);
    const ana = await browser('203.0.113.7')(link.pathname + link.search);
    expect(ana.status).toBe(403);
    expect(await ana.text()).toContain('Type the code instead');
    // The attacker's waiting window gets nothing.
    const res = await attacker('/authorize', form({ step: 'poll', handle: hidden(page, 'handle'), login: hidden(page, 'login') }));
    expect(await res.json()).toEqual({ waiting: true });
  });

  it('signs up a new address only once it has typed the emailed code', async () => {
    const clientId = await registerClient();
    const { b, verifier, html } = await startSignIn(clientId);
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'New@Example.com', consent: 'yes' }))).text();
    // The same page and the same kind of email as for someone with an account.
    expect(page).toContain('Check your email');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('new@example.com');
    // Asking for a code makes no account: an address nobody confirms never becomes one.
    expect(await findUserByEmail(env.DB, 'new@example.com')).toBeNull();
    const wrong = await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: '000000' }));
    expect(wrong.status).toBe(400);
    expect(await findUserByEmail(env.DB, 'new@example.com')).toBeNull();
    const done = await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: codeIn(sent[0]!) }));
    expect(done.status).toBe(302);
    const user = await findUserByEmail(env.DB, 'new@example.com');
    expect(user).toMatchObject({ status: 'active', invited_by: null });
    expect(user!.consented_at).toBeGreaterThan(0);
    const client = await mcpAs((await exchange(clientId, done.headers.get('Location')!, verifier)).access_token);
    expect(((await client.callTool({ name: 'get_profile', arguments: {} })).structuredContent as { email: string }).email).toBe('new@example.com');
  });

  it("does not make an account when the emailed link is opened in someone else's browser", async () => {
    const clientId = await registerClient();
    const { b: attacker, html } = await startSignIn(clientId, browser('198.51.100.66'));
    const page = await (await attacker('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'victim@example.com', consent: 'yes' }))).text();
    const link = linkIn(sent[0]!);
    expect((await browser('203.0.113.7')(link.pathname + link.search)).status).toBe(403);
    expect(await (await attacker('/authorize', form({ step: 'poll', handle: hidden(page, 'handle'), login: hidden(page, 'login') }))).json()).toEqual({ waiting: true });
    expect(await findUserByEmail(env.DB, 'victim@example.com')).toBeNull();
  });

  it('limits new addresses per IP, so a stranger cannot be flooded from one place', async () => {
    const clientId = await registerClient();
    const statuses: number[] = [];
    for (let n = 0; n < 5; n++) {
      const { b, html } = await startSignIn(clientId, browser('198.51.100.9'));
      statuses.push((await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: `fresh${n}@example.com`, consent: 'yes' }))).status);
    }
    // Past the limit the page looks the same (a different answer would show which addresses have no account); only the mail stops.
    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    expect(sent).toHaveLength(3);
  });

  it('refuses an address that is not strictly an email, before anything is stored or sent', async () => {
    const clientId = await registerClient();
    for (const email of ['a@b.c', 'a b@example.com', `${'x'.repeat(250)}@example.com`, 'a@@example.com']) {
      const { b, html } = await startSignIn(clientId);
      expect((await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email, consent: 'yes' }))).status).toBe(400);
    }
    expect(sent).toHaveLength(0);
  });

  it('stops creating accounts for the day at the ceiling, but still signs existing people in', async () => {
    const t = Date.now();
    await env.DB.batch(Array.from({ length: MAX_NEW_ACCOUNTS_PER_DAY }, (_, n) => env.DB.prepare("INSERT INTO users (id, email, status, created_at) VALUES (?, ?, 'active', ?)").bind(`u${n}`, `u${n}@example.com`, t)));
    const clientId = await registerClient();
    const { b, html } = await startSignIn(clientId);
    const res = await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'late@example.com', consent: 'yes' }));
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(0);
    expect(await findUserByEmail(env.DB, 'late@example.com')).toBeNull();
    const again = await startSignIn(clientId);
    const ok = await again.b('/authorize', form({ step: 'email', handle: hidden(again.html, 'handle'), email: 'ana@example.com', consent: 'yes' }));
    expect(ok.status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('with sign-up closed, an unknown address gets the same page, no email and no way in', async () => {
    const closed = { ...env, SIGNUPS_CLOSED: '1' } as unknown as Env;
    const open = env;
    env = closed;
    try {
      const clientId = await registerClient();
      const { b, html } = await startSignIn(clientId);
      const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'stranger@example.com', consent: 'yes' }))).text();
      expect(page).toContain('Check your email');
      expect(sent).toHaveLength(0);
      const res = await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: '123456' }));
      expect(res.status).toBe(400);
      expect(await findUserByEmail(env.DB, 'stranger@example.com')).toBeNull();
    } finally {
      env = open;
    }
  });

  it('says so when the email with the code cannot be sent, and voids that sign-in', async () => {
    const { b, html } = await startSignIn(await registerClient());
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fail = vi.spyOn(sent, 'push').mockImplementation(() => {
      throw new Error('quota reached');
    });
    try {
      const res = await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'new@example.com', consent: 'yes' }));
      const text = await res.text();
      expect(res.status).toBe(503);
      expect(text).toContain('on my side');
      expect(text).not.toContain('on their way');
      const row = await env.DB.prepare('SELECT completed_at FROM login_requests WHERE email = ?').bind('new@example.com').first<{ completed_at: number | null }>();
      expect(row?.completed_at).not.toBeNull();
    } finally {
      fail.mockRestore();
      log.mockRestore();
    }
  });

  it('needs the consent box', async () => {
    const { b, html } = await startSignIn(await registerClient());
    const res = await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com' }));
    expect(await res.text()).toContain('consent');
    expect(sent).toHaveLength(0);
  });

  it('allows 5 wrong codes, then voids the sign-in', async () => {
    const { b, html } = await startSignIn(await registerClient());
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).text();
    const right = codeIn(sent[0]!);
    const wrong = right === '000000' ? '111111' : '000000';
    const attempt = (code: string) => b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code }));
    for (let i = 0; i < 5; i++) expect((await attempt(wrong)).status).toBe(400);
    const last = await attempt(right);
    expect(last.status).toBe(400);
    expect(await last.text()).toContain('expired or was used too many times');
  });

  it('counts parallel guesses too: at most 5 codes are ever compared', async () => {
    const { b, html } = await startSignIn(await registerClient());
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).text();
    const right = codeIn(sent[0]!);
    const guesses = Array.from({ length: 30 }, (_, i) => String(i).padStart(6, '0')).filter((c) => c !== right);
    await Promise.all(guesses.map((code) => b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code }))));
    const row = await env.DB.prepare('SELECT attempts FROM login_requests WHERE id = ?').bind(hidden(page, 'login')).first<{ attempts: number }>();
    expect(row!.attempts).toBe(5);
    expect((await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: right }))).status).toBe(400);
  });

  it('does not let another browser finish with the code', async () => {
    const clientId = await registerClient();
    const { b, html } = await startSignIn(clientId);
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).text();
    const other = browser('198.51.100.9');
    const res = await other('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: codeIn(sent[0]!) }));
    expect(res.status).toBe(400);
    // The real browser can still finish.
    const ok = await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: codeIn(sent[0]!) }));
    expect(ok.status).toBe(302);
  });

  it('limits sign-in emails per address', async () => {
    const clientId = await registerClient();
    for (let i = 0; i < 5; i++) {
      const { b, html } = await startSignIn(clientId);
      expect((await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).status).toBe(200);
    }
    const { b, html } = await startSignIn(clientId);
    expect((await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).status).toBe(429);
    expect(sent).toHaveLength(5);
  });

  it('keeps the email limit under parallel requests', async () => {
    const clientId = await registerClient();
    const starts = await Promise.all(Array.from({ length: 12 }, () => startSignIn(clientId)));
    await Promise.all(starts.map(({ b, html }) => b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))));
    expect(sent.length).toBeLessThanOrEqual(5);
  });

  it('refuses the token once the account is deleted', async () => {
    const clientId = await registerClient();
    const { b, verifier, html } = await startSignIn(clientId);
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }))).text();
    const done = await b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: codeIn(sent[0]!) }));
    const { access_token } = await exchange(clientId, done.headers.get('Location')!, verifier);
    const client = await mcpAs(access_token);
    await client.callTool({ name: 'delete_my_account', arguments: { confirm: 'delete my account' } });
    expect(await findUserByEmail(env.DB, 'ana@example.com')).toBeNull();
    const after = await worker.fetch(new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${access_token}`, 'content-type': 'application/json' }, body: '{}' }), env, ctx);
    expect(after.status).toBe(401);
  });

  it('serves the privacy notice', async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}/privacy`), env, ctx);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('EU');
    expect(text).toContain('privacy@fitwell.test');
    expect(text).toContain('How long');
    expect(text).toContain('Sign-in records are deleted after 30 days');
  });

  it('serves the terms of service', async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}/terms`), env, ctx);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('Terms of service');
    expect(text).toContain('Not medical advice');
    expect(text).toContain('privacy@fitwell.test');
  });

  it('serves a support page with the contact address', async () => {
    const res = await worker.fetch(new Request(`${ORIGIN}/support`), env, ctx);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('privacy@fitwell.test');
    expect(text).not.toContain('/request-access');
  });

  it("answers OpenAI's domain challenge only while the secret is set", async () => {
    const path = `${ORIGIN}/.well-known/openai-apps-challenge`;
    expect((await worker.fetch(new Request(path), env, ctx)).status).toBe(404);
    const withToken = { ...env, OPENAI_APPS_CHALLENGE: 'tok-123\n' } as typeof env;
    const res = await worker.fetch(new Request(path), withToken, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(await res.text()).toBe('tok-123');
  });

  it('deletes sign-in requests older than 30 days whenever a code is asked for', async () => {
    const day = 86_400_000;
    const add = (id: string, age: number) =>
      env.DB.prepare('INSERT INTO login_requests (id, email, user_id, code_hash, link_hash, browser_hash, ip, created_at, expires_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)')
        .bind(id, 'someone@example.com', 'x', 'x', 'x', '198.51.100.1', Date.now() - age, Date.now() - age + 600_000)
        .run();
    await add('old', 31 * day);
    await add('recent', 29 * day);
    const clientId = await registerClient();
    const { b, html } = await startSignIn(clientId);
    await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email: 'ana@example.com', consent: 'yes' }));
    const ids = (await env.DB.prepare("SELECT id FROM login_requests WHERE email = 'someone@example.com'").all<{ id: string }>()).results.map((r) => r.id);
    expect(ids).toEqual(['recent']);
  });
});

describe('directory reviewer sign-in (REVIEW_LOGIN)', () => {
  const REVIEW = 'review@fitwell.fyi';
  const CODE = '246810';
  async function withReviewLogin(secret: string, extra: Partial<Env> = {}) {
    ({ env, sent } = createTestEnv({ REVIEW_LOGIN: secret, ...extra } as Partial<Env>));
    await inviteUser(env.DB, 'ana@example.com');
    await inviteUser(env.DB, REVIEW);
  }
  async function enterEmail(email: string) {
    const clientId = await registerClient();
    const { b, verifier, html } = await startSignIn(clientId);
    const page = await (await b('/authorize', form({ step: 'email', handle: hidden(html, 'handle'), email, consent: 'yes' }))).text();
    const code = (c: string) => b('/authorize', form({ step: 'code', handle: hidden(page, 'handle'), login: hidden(page, 'login'), code: c }));
    return { clientId, verifier, page, code };
  }

  it('signs the review address in with the fixed code and sends no email', async () => {
    await withReviewLogin(` Review@Fitwell.fyi:${CODE} `);
    const { clientId, verifier, page, code } = await enterEmail(REVIEW);
    expect(page).toContain('Check your email');
    expect(sent).toHaveLength(0);
    const done = await code(CODE);
    expect(done.status).toBe(302);
    const tokens = await exchange(clientId, done.headers.get('Location')!, verifier);
    const res = await (await mcpAs(tokens.access_token)).callTool({ name: 'get_profile', arguments: {} });
    expect((res.structuredContent as { email: string }).email).toBe(REVIEW);
  });

  it('keeps the attempt limit and leaves everyone else on emailed codes', async () => {
    await withReviewLogin(`${REVIEW}:${CODE}`);
    const review = await enterEmail(REVIEW);
    expect((await review.code('111111')).status).toBe(400);
    expect((await review.code(CODE)).status).toBe(302);

    const ana = await enterEmail('ana@example.com');
    expect(sent.map((m) => m.to)).toEqual(['ana@example.com']);
    if (codeIn(sent[0]!) !== CODE) expect((await ana.code(CODE)).status).toBe(400);
    expect((await ana.code(codeIn(sent[0]!))).status).toBe(302);
  });

  it('stops taking the fixed code after 20 wrong guesses across sign-ins', async () => {
    await withReviewLogin(`${REVIEW}:${CODE}`);
    for (let i = 0; i < 4; i++) {
      const { code } = await enterEmail(REVIEW);
      for (let j = 0; j < 5; j++) expect((await code('111111')).status).toBe(400);
    }
    const { code } = await enterEmail(REVIEW);
    expect(sent.map((m) => m.to)).toEqual([REVIEW]); // a random, emailed code from now on
    if (codeIn(sent[0]!) !== CODE) expect((await code(CODE)).status).toBe(400);
  });

  it('counts only wrong codes: a successful sign-in uses none of the allowance', async () => {
    await withReviewLogin(`${REVIEW}:${CODE}`);
    for (let i = 0; i < 3; i++) {
      const { code } = await enterEmail(REVIEW);
      for (let j = 0; j < 4; j++) expect((await code('111111')).status).toBe(400);
      expect((await code(CODE)).status).toBe(302);
    }
    // 12 wrong so far, and a new sign-in could take 5 more: still within 20, so the fixed code works.
    expect((await (await enterEmail(REVIEW)).code(CODE)).status).toBe(302);
    expect(sent).toHaveLength(0);
  });

  it('counts sign-ins that are still open, so opening several at once gives no extra guesses', async () => {
    await withReviewLogin(`${REVIEW}:${CODE}`);
    const open = [];
    for (let i = 0; i < 5; i++) open.push(await enterEmail(REVIEW));
    // Four open sign-ins could take 20 wrong codes between them; the fifth gets a random, emailed code.
    expect(sent.map((m) => m.to)).toEqual([REVIEW]);
    if (codeIn(sent[0]!) !== CODE) expect((await open[4]!.code(CODE)).status).toBe(400);
    expect((await open[0]!.code(CODE)).status).toBe(302);
  });

  it('signs the reviewer up like anyone new, with the fixed code and no email, unless sign-up is closed', async () => {
    ({ env, sent } = createTestEnv({ REVIEW_LOGIN: `${REVIEW}:${CODE}` } as Partial<Env>));
    const { code } = await enterEmail(REVIEW);
    expect(sent).toHaveLength(0);
    expect((await code(CODE)).status).toBe(302);
    ({ env, sent } = createTestEnv({ REVIEW_LOGIN: `${REVIEW}:${CODE}`, SIGNUPS_CLOSED: '1' } as Partial<Env>));
    expect((await (await enterEmail(REVIEW)).code(CODE)).status).toBe(400);
  });

  it('is off when the secret is malformed', async () => {
    for (const secret of [`${REVIEW}:12345`, REVIEW]) {
      await withReviewLogin(secret);
      const { code } = await enterEmail(REVIEW);
      expect(sent.map((m) => m.to)).toEqual([REVIEW]); // back to an emailed random code
      if (codeIn(sent[0]!) !== CODE) expect((await code(CODE)).status).toBe(400);
    }
  });
});

describe('icon', () => {
  it.each([
    ['/favicon.ico', 'image/x-icon', [0, 0, 1, 0]], // ICO header: reserved 0, type 1
    ['/icon-512.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]],
    ['/apple-touch-icon.png', 'image/png', [0x89, 0x50, 0x4e, 0x47]],
    ['/logo.svg', 'image/svg+xml', [0x3c, 0x73, 0x76, 0x67]], // <svg
    ['/paper/door.webp', 'image/webp', [0x52, 0x49, 0x46, 0x46]], // RIFF
  ])('serves %s', async (path, type, magic) => {
    const res = await worker.fetch(new Request(ORIGIN + path), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(type);
    expect([...new Uint8Array(await res.arrayBuffer()).slice(0, 4)]).toEqual(magic);
  });
});

describe('the pictures on the pages', () => {
  it('serves every one a page can show, and nothing else', async () => {
    const get = (name: string) => worker.fetch(new Request(`${ORIGIN}/paper/${name}.webp`), env, ctx);
    for (const name of Object.keys(PAGE_PICTURES)) expect((await get(name)).status, name).toBe(200);
    for (const name of ['nothing', 'constructor', 'o-cat']) expect((await get(name)).status, name).toBe(404);
  });

  it('leaves the serious pages without one', async () => {
    for (const path of ['/privacy', '/terms', '/support']) expect(await (await worker.fetch(new Request(ORIGIN + path), env, ctx)).text(), path).not.toContain('/paper/');
  });
});

describe('robot check (Turnstile)', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Cloudflare's answer, by token: "good" passes, anything else fails; "down" is an unreachable service. */
  function stubVerify() {
    const calls: URLSearchParams[] = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
      const body = init!.body as URLSearchParams;
      calls.push(body);
      if (body.get('response') === 'down') throw new Error('unreachable');
      return Response.json({ success: body.get('response') === 'good' });
    });
    return calls;
  }

  const withCheck = () => {
    env = { ...env, TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET: 'secret' } as unknown as Env;
  };
  const ask = async (token: string | undefined, email = 'ana@example.com') => {
    const { b, html } = await startSignIn(await registerClient());
    const fields: Record<string, string> = { step: 'email', handle: hidden(html, 'handle'), email, consent: 'yes' };
    if (token !== undefined) fields['cf-turnstile-response'] = token;
    return b('/authorize', form(fields));
  };

  it('shows the widget, and lets Cloudflare load, only on the form that has it', async () => {
    withCheck();
    const withIt = await startSignIn(await registerClient());
    expect(withIt.html).toContain('class="cf-turnstile" data-sitekey="0xSITE"');
    expect(withIt.html).toContain('https://challenges.cloudflare.com/turnstile/v0/api.js');
    expect(withIt.csp).toContain('script-src');
    expect(withIt.csp).toContain('frame-src https://challenges.cloudflare.com');
    env = { ...env, TURNSTILE_SECRET: '' } as unknown as Env; // half configured: off
    const off = await startSignIn(await registerClient());
    expect(off.html).not.toContain('cf-turnstile');
    expect(off.csp).not.toContain('challenges.cloudflare.com');
  });

  it('sends the code when the check passes, and tells Cloudflare the secret and the IP', async () => {
    withCheck();
    const calls = stubVerify();
    expect((await ask('good')).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(calls[0]!.get('secret')).toBe('secret');
    expect(calls[0]!.get('remoteip')).toBe('203.0.113.7');
  });

  it.each([['a missing token', undefined], ['an empty one', ''], ['a bad one', 'bad'], ['an oversized one', 'x'.repeat(3000)]])('stores nothing and sends nothing with %s', async (_n, token) => {
    withCheck();
    stubVerify();
    const res = await ask(token, 'robot@example.com');
    expect(res.status).toBe(403);
    expect(sent).toHaveLength(0);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM login_requests').first<number>('n')).toBe(0);
  });

  it('fails closed when Cloudflare cannot be reached', async () => {
    withCheck();
    stubVerify();
    expect((await ask('down')).status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  it('is off, with no check and no call to Cloudflare, until both keys are set', async () => {
    const calls = stubVerify();
    expect((await ask(undefined)).status).toBe(200);
    expect(calls).toHaveLength(0);
  });
});
