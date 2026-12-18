// A person's own API key (T9a): kept encrypted and bound to them, shown only as its last four characters, added only through one-time links with a few tries,
// recognised in a chat message of any provider (and never in an ordinary one), and checked with one call before it is saved.
import { describe, expect, it } from 'vitest';
import { checkAnthropicKey, KEY_CHECK_TEXT } from '../src/coach/providers/anthropicKey';
import { keyIn } from '../src/coach/providers/keyPatterns';
import { OWN_MODELS, ownModel } from '../src/coach/providers/models';
import {
  activeKey,
  createKeyToken,
  finishKeyToken,
  hasWorkingKey,
  KEY_TOKEN_TTL_MS,
  keyInfo,
  MAX_KEY_ATTEMPTS,
  markKeyError,
  peekKeyToken,
  removeKey,
  saveKey,
  tryKeyToken,
} from '../src/coach/keys';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

// Every key in these tests is made up, and written in two pieces so that no secret scanner mistakes a test file for a leak.
// 32 bytes, base64: what `openssl rand -base64 32` makes.
const SECRET = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i * 7 + 3)));
const OTHER_SECRET = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i * 5 + 1)));
const KEY = 'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

async function setup() {
  const { env } = createTestEnv();
  const ana = await signedInUser(env, 'ana@example.com');
  const bo = await signedInUser(env, 'bo@example.com');
  return { db: env.DB, ana, bo };
}

describe('storing a key', () => {
  it('keeps it encrypted: nothing of the key is in the database, and only the last four characters can be read back', async () => {
    const { db, ana } = await setup();
    const info = await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    expect(info).toEqual({ provider: 'anthropic', last4: 'WXYZ', model: 'auto', lastError: null });
    const row = await db.prepare('SELECT * FROM coach_keys WHERE user_id = ?').bind(ana.id).first<Record<string, unknown>>();
    expect(JSON.stringify(row)).not.toContain('abcdefghijkl');
    expect(JSON.stringify(row)).not.toContain('sk-ant');
    expect(await keyInfo(db, ana.id)).toEqual({ provider: 'anthropic', last4: 'WXYZ', model: 'auto', lastError: null });
  });

  it('decrypts only for the turn that uses it, with the right server secret', async () => {
    const { db, ana } = await setup();
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'claude-sonnet-5-5' });
    expect(await activeKey(db, SECRET, ana.id)).toMatchObject({ apiKey: KEY, last4: 'WXYZ', model: 'claude-sonnet-5-5' });
    // Another secret cannot read it; neither can a server that has none.
    expect(await activeKey(db, OTHER_SECRET, ana.id)).toBeNull();
    expect(await activeKey(db, undefined, ana.id)).toBeNull();
  });

  it('is bound to the person: a stored key copied to another person\'s row does not decrypt', async () => {
    const { db, ana, bo } = await setup();
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    const row = (await db.prepare('SELECT ciphertext, iv FROM coach_keys WHERE user_id = ?').bind(ana.id).first<{ ciphertext: string; iv: string }>())!;
    await db.prepare("INSERT INTO coach_keys (user_id, provider, ciphertext, iv, last4, model, created_at) VALUES (?, 'anthropic', ?, ?, 'WXYZ', 'auto', 1)").bind(bo.id, row.ciphertext, row.iv).run();
    expect(await activeKey(db, SECRET, bo.id)).toBeNull();
    expect(await activeKey(db, SECRET, ana.id)).not.toBeNull();
  });

  it('uses a new random value for each save: the same key is never stored twice alike', async () => {
    const { db, ana } = await setup();
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    const first = await db.prepare('SELECT ciphertext, iv FROM coach_keys WHERE user_id = ?').bind(ana.id).first<{ ciphertext: string; iv: string }>();
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    const second = await db.prepare('SELECT ciphertext, iv FROM coach_keys WHERE user_id = ?').bind(ana.id).first<{ ciphertext: string; iv: string }>();
    expect(second!.iv).not.toBe(first!.iv);
    expect(second!.ciphertext).not.toBe(first!.ciphertext);
  });

  it('refuses a secret that is not 32 bytes', async () => {
    const { db, ana } = await setup();
    await expect(saveKey(db, btoa('too short'), ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' })).rejects.toThrow(/32 bytes/);
  });

  it('puts a key that failed out of use until it is saved again, and removes it for good', async () => {
    const { db, ana } = await setup();
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    expect(await hasWorkingKey(db, SECRET, ana.id)).toBe(true);
    await markKeyError(db, ana.id, 'no_credit');
    expect(await hasWorkingKey(db, SECRET, ana.id)).toBe(false);
    expect(await activeKey(db, SECRET, ana.id)).toBeNull();
    expect(await keyInfo(db, ana.id)).toMatchObject({ lastError: 'no_credit', last4: 'WXYZ' });
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    expect(await hasWorkingKey(db, SECRET, ana.id)).toBe(true);
    expect(await removeKey(db, ana.id)).toBe(true);
    expect(await removeKey(db, ana.id)).toBe(false);
    expect(await keyInfo(db, ana.id)).toBeNull();
  });

  it('is deleted with the person', async () => {
    const { db, ana } = await setup();
    await saveKey(db, SECRET, ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await createKeyToken(db, ana.id);
    await db.prepare('DELETE FROM users WHERE id = ?').bind(ana.id).run();
    expect(await keyInfo(db, ana.id)).toBeNull();
    expect((await db.prepare('SELECT COUNT(*) AS n FROM key_tokens').first<{ n: number }>())!.n).toBe(0);
  });
});

describe('the one-time link', () => {
  it('works for the person it was made for, for 15 minutes, and stops once used', async () => {
    const { db, ana } = await setup();
    const t = await createKeyToken(db, ana.id, 1_000);
    expect(await peekKeyToken(db, t, 1_000)).toBe(ana.id);
    expect(await peekKeyToken(db, t, 1_000 + KEY_TOKEN_TTL_MS - 1)).toBe(ana.id);
    expect(await peekKeyToken(db, t, 1_000 + KEY_TOKEN_TTL_MS)).toBeNull();
    expect(await peekKeyToken(db, 'not-a-token', 1_000)).toBeNull();
    await finishKeyToken(db, t, 2_000);
    expect(await peekKeyToken(db, t, 2_000)).toBeNull();
    expect(await tryKeyToken(db, t, 2_000)).toBeNull();
  });

  it('is stored only as a hash, and a new link replaces the earlier one', async () => {
    const { db, ana } = await setup();
    const first = await createKeyToken(db, ana.id, 1_000);
    const second = await createKeyToken(db, ana.id, 2_000);
    expect(await peekKeyToken(db, first, 2_000)).toBeNull();
    expect(await peekKeyToken(db, second, 2_000)).toBe(ana.id);
    const rows = await db.prepare('SELECT token_hash FROM key_tokens').all<{ token_hash: string }>();
    expect(rows.results.map((r) => r.token_hash)).not.toContain(second);
  });

  it('allows a few tries at saving a key and then dies, so it cannot be used to test a list of keys', async () => {
    const { db, ana } = await setup();
    const t = await createKeyToken(db, ana.id, 1_000);
    for (let i = 0; i < MAX_KEY_ATTEMPTS; i++) expect(await tryKeyToken(db, t, 1_000)).toBe(ana.id);
    expect(await tryKeyToken(db, t, 1_000)).toBeNull();
    expect(await peekKeyToken(db, t, 1_000)).toBeNull();
  });
});

describe('recognising a key in a message', () => {
  it('knows the keys of the providers it will meet', () => {
    expect(keyIn(`here: ${KEY}`)).toBe('Anthropic');
    expect(keyIn('sk-or-v1-' + '0123456789abcdef0123456789abcdef0123456789abcdef')).toBe('OpenRouter');
    expect(keyIn('sk-proj-' + 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH')).toBe('OpenAI');
    expect(keyIn('sk-' + 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEF')).toBe('OpenAI');
    expect(keyIn('AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q')).toBe('Google');
    expect(keyIn('my key is\n' + KEY + '\nplease use it')).toBe('Anthropic');
  });

  it('never catches an ordinary message', () => {
    for (const t of [
      'I ate 2 eggs and a slice of toast',
      'had 300 g of rice, about 200 g of chicken breast',
      'see https://fitwell.fyi/privacy and https://example.com/a-very-long-path-with-many-words-in-it-please',
      'my task-management-and-planning-app-for-the-gym-schedule is great',
      'risk-adjusted-weekly-training-plan-for-the-next-twelve-weeks',
      'sk-learn',
      'weight 82.4 kg, bf 18%',
      '2026-12-11T12:00:00Z',
      'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8',
      '',
    ])
      expect(keyIn(t), t).toBeNull();
    expect(keyIn(undefined)).toBeNull();
    expect(keyIn(null)).toBeNull();
  });
});

describe('the models to choose from', () => {
  it('is a fixed list, with a cost estimate each, led by the automatic routing', () => {
    expect(OWN_MODELS.map((m) => m.id)).toEqual(['auto', 'claude-sonnet-5-5', 'claude-haiku-5-5']);
    // The page writes "about $" in front of it: the figure itself must not carry the word again.
    for (const m of OWN_MODELS) expect(m.approxMonthlyUsd).toMatch(/^\d+( to \d+)?$/);
    expect(ownModel('auto')?.checkWith).toBe('claude-haiku-5-5');
    expect(ownModel('gpt-whatever')).toBeUndefined();
  });
});

describe('checking a key before it is saved', () => {
  const answering = (status: number, body: object = {}) => {
    const calls: { url: string; key: string | null; body: unknown }[] = [];
    const doFetch = (async (url: string, init: { headers: Record<string, string> | Headers; body: string }) => {
      const headers = new Headers(init.headers);
      // The SDK sends the key as a bearer token (or as x-api-key): either way it is the key.
      calls.push({ url: String(url), key: headers.get('x-api-key') ?? headers.get('authorization')?.replace(/^Bearer /, '') ?? null, body: JSON.parse(init.body) });
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    return { doFetch, calls };
  };
  const error = (type: string, message: string) => ({ type: 'error', error: { type, message } });

  it('makes one call of one token to the chosen model with the key, and accepts what Anthropic accepts', async () => {
    const a = answering(200, { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'h' }], stop_reason: 'max_tokens', usage: { input_tokens: 8, output_tokens: 1 } });
    expect(await checkAnthropicKey(KEY, 'claude-haiku-5-5', a.doFetch)).toEqual({ ok: true });
    expect(a.calls).toHaveLength(1);
    expect(a.calls[0]).toMatchObject({ url: expect.stringContaining('/v1/messages'), key: KEY, body: { model: 'claude-haiku-5-5', max_tokens: 1 } });
  });

  it('says why a key is no good: invalid, no credit, no access to the model, rate limited, or Anthropic unreachable', async () => {
    expect(await checkAnthropicKey(KEY, 'm', answering(401, error('authentication_error', 'invalid x-api-key')).doFetch)).toEqual({ ok: false, reason: 'bad_key' });
    expect(await checkAnthropicKey(KEY, 'm', answering(400, error('invalid_request_error', 'Your credit balance is too low to access the Anthropic API.')).doFetch)).toEqual({ ok: false, reason: 'no_credit' });
    expect(await checkAnthropicKey(KEY, 'm', answering(404, error('not_found_error', 'model: nope')).doFetch)).toEqual({ ok: false, reason: 'no_model' });
    expect(await checkAnthropicKey(KEY, 'm', answering(429, error('rate_limit_error', 'slow down')).doFetch)).toEqual({ ok: false, reason: 'rate_limited' });
    expect(await checkAnthropicKey(KEY, 'm', answering(500, error('api_error', 'oops')).doFetch)).toEqual({ ok: false, reason: 'unavailable' });
    expect(await checkAnthropicKey(KEY, 'm', (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toEqual({ ok: false, reason: 'unavailable' });
    for (const text of Object.values(KEY_CHECK_TEXT)) expect(text).not.toContain(KEY);
  });
});
