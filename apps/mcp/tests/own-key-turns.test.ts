// A turn on a person's own API key (T9a): it runs on their key and model choice, is never counted against their daily allowance or our cost, never falls
// back to our key, and a refused key is put out of use with a link to put it right. Through the conversation, the turn setup and the Durable Object.
import { afterEach, describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { registerConnector } from '../src/channels/registry';
import { AI_OFF_REPLY } from '../src/coach/ai';
import { ConversationObject } from '../src/coach/conversationObject';
import { activeKey, keyInfo, markKeyError, saveKey } from '../src/coach/keys';
import { LIMIT_REPLY } from '../src/coach/limits';
import { DEFAULT_FAST_MODEL, DEFAULT_SMART_MODEL, OwnKeyUnavailable, startTurn, type CoachEnv } from '../src/coach/runtime';
import type { Inbound } from '../src/coach/conversation';
import { costReport, recordUsage, usageOn } from '../src/data/channels';
import { createTestEnv } from './support/env';
import { rig, say, say1, SONNET } from './support/conversationKit';
import { signedInUser } from './support/mcp';

const SECRET = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i * 7 + 3)));
const OWN = 'sk-ant-' + 'api03-ownkeyownkeyownkeyownkeyownkey-OWN1';
const OURS = 'sk-ant-' + 'api03-ourkeyourkeyourkeyourkeyourkey-OUR1';
const usage = { inputTokens: 100, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 20 };

afterEach(() => vi.unstubAllGlobals());

describe('what a turn on their own key records', () => {
  it('keeps their usage apart: the tokens and the messages, marked as theirs, and no cost to us', async () => {
    const r = await rig([say('Logged.')], { source: 'own' });
    await say1(r, 'had rice');
    expect(r.used).toEqual([{ day: '2026-12-10', tokens: 100, cost: 0, messages: 1, model: `own:${SONNET}` }]);
  });

  it('counts a turn on our key as before, at its price', async () => {
    const r = await rig([say('Logged.')]);
    await say1(r, 'had rice');
    expect(r.used).toHaveLength(1);
    expect(r.used[0]!.model).toBe(SONNET);
    expect(r.used[0]!.cost).toBeGreaterThan(0);
  });

  it('is not part of the daily allowance or of our cost report, which show only what our key paid for', async () => {
    const { env } = createTestEnv();
    const ana = await signedInUser(env, 'ana@example.com');
    const bo = await signedInUser(env, 'bo@example.com');
    await recordUsage(env.DB, ana.id, '2026-12-10', usage, 500_000, 3, 'claude-sonnet-5-5');
    await recordUsage(env.DB, ana.id, '2026-12-10', usage, 0, 40, 'own:claude-sonnet-5-5');
    await recordUsage(env.DB, bo.id, '2026-12-10', usage, 0, 12, 'own:claude-haiku-5-5');
    expect(await usageOn(env.DB, ana.id, '2026-12-10')).toMatchObject({ messages: 3, costMicros: 500_000 });
    expect(await usageOn(env.DB, bo.id, '2026-12-10')).toMatchObject({ messages: 0, costMicros: 0 });
    const report = await costReport(env.DB, '2026-12-10');
    expect(report).toMatchObject({ people: 1, messages: 3, costMicros: 500_000, own: { people: 2, messages: 52 } });
    expect(report.byModel.map((m) => m.model)).toEqual(['claude-sonnet-5-5']);
  });
});

describe('when their key does not work', () => {
  it('tells them which and where to put it right, and never tries our key instead', async () => {
    const r = await rig([new Error('401')], { source: 'own', classify: 'bad_key', onKeyFailure: async (kind) => `FIX ${kind}` });
    await say1(r, 'had rice');
    expect(r.sent.map((s) => s.reply)).toEqual([{ type: 'text', text: 'FIX bad_key' }]);
    // One turn was started and nothing was retried on another model or key.
    expect(r.started).toHaveLength(1);
    expect(r.script).toEqual([]);
  });

  it('says it is out of credit when it is', async () => {
    const r = await rig([new Error('402')], { source: 'own', classify: 'no_credit', onKeyFailure: async (kind) => `FIX ${kind}` });
    await say1(r, 'had rice');
    expect(r.sent.map((s) => s.reply)).toEqual([{ type: 'text', text: 'FIX no_credit' }]);
  });

  it('says a busy or rate-limited key is theirs to wait out, not a problem on our side', async () => {
    for (const classify of ['rate_limited', 'overloaded'] as const) {
      const r = await rig([new Error('429')], { source: 'own', classify, onKeyFailure: async () => 'NOT THIS' });
      await say1(r, 'had rice');
      expect(r.sent.map((s) => (s.reply as { text: string }).text)).toEqual(['Your API key is rate-limited or busy right now. Try again in a minute.']);
    }
  });

  it('does not use the fix-it reply when it was our key that failed', async () => {
    const r = await rig([new Error('401')], { classify: 'bad_key', onKeyFailure: async () => 'NOT THIS' });
    await say1(r, 'had rice');
    expect((r.sent[0]!.reply as { text: string }).text).toBe('The coach is not available right now. This is on my side and I have been told.');
  });
});

describe('setting up a turn', () => {
  const env = async (extra: Partial<CoachEnv> = {}) => {
    const t = createTestEnv({ ANTHROPIC_API_KEY: OURS, ...extra } as unknown as Partial<Env>);
    const ana = await signedInUser(t.env, 'ana@example.com');
    return { env: t.env as CoachEnv, ana };
  };
  /** The key each Anthropic client was made with. */
  const clients = () => {
    const made: string[] = [];
    return { made, client: (apiKey: string) => (made.push(apiKey), new Anthropic({ apiKey })) };
  };

  it('runs on our key and our models for someone without a key of their own', async () => {
    const { env: e, ana } = await env({ KEY_ENCRYPTION_KEY: SECRET } as Partial<CoachEnv>);
    const c = clients();
    const rt = await startTurn(e, ana.id, 'telegram', 'smart', { client: c.client });
    expect(c.made).toEqual([OURS]);
    expect(rt.source).toBe('ours');
    expect(rt.deps.model).toBe(DEFAULT_SMART_MODEL);
    await rt.close();
  });

  it('runs on their key, with the model they chose, when they have one that works', async () => {
    const { env: e, ana } = await env({ KEY_ENCRYPTION_KEY: SECRET } as Partial<CoachEnv>);
    await saveKey(e.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'claude-sonnet-5-5' });
    const c = clients();
    const smart = await startTurn(e, ana.id, 'telegram', 'smart', { client: c.client });
    // One model for everything: a fast turn asked for runs on the one they chose, with every tool.
    const fast = await startTurn(e, ana.id, 'telegram', 'fast', { client: c.client });
    expect(c.made).toEqual([OWN, OWN]);
    expect([smart.source, fast.source]).toEqual(['own', 'own']);
    expect([smart.deps.model, fast.deps.model]).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-5']);
    expect((await fast.deps.toolbox.tools).some((t) => t.name === 'hand_over')).toBe(false);
    await smart.close();
    await fast.close();
  });

  it('with "automatic" it routes as ours does: the fast model for everyday messages, the smart one for the rest', async () => {
    const { env: e, ana } = await env({ KEY_ENCRYPTION_KEY: SECRET } as Partial<CoachEnv>);
    await saveKey(e.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    const c = clients();
    const fast = await startTurn(e, ana.id, 'telegram', 'fast', { client: c.client });
    const smart = await startTurn(e, ana.id, 'telegram', 'smart', { client: c.client });
    expect([fast.deps.model, smart.deps.model]).toEqual([DEFAULT_FAST_MODEL, DEFAULT_SMART_MODEL]);
    expect(c.made).toEqual([OWN, OWN]);
    await fast.close();
    await smart.close();
  });

  it('goes back to ours while their key is out of use, and starts nothing when neither works', async () => {
    const { env: e, ana } = await env({ KEY_ENCRYPTION_KEY: SECRET } as Partial<CoachEnv>);
    await saveKey(e.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    await markKeyError(e.DB, ana.id, 'no_credit');
    const c = clients();
    const rt = await startTurn(e, ana.id, 'telegram', 'smart', { client: c.client });
    expect([c.made, rt.source]).toEqual([[OURS], 'ours']);
    await rt.close();
    const none = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET } as unknown as Partial<Env>);
    const bo = await signedInUser(none.env, 'bo@example.com');
    await expect(startTurn(none.env as CoachEnv, bo.id, 'telegram')).rejects.toThrow('ANTHROPIC_API_KEY is not set');
    // With only their key, no key of ours is needed.
    await saveKey(none.env.DB, SECRET, bo.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    const own = await startTurn(none.env as CoachEnv, bo.id, 'telegram', 'smart', { client: c.client });
    expect(own.source).toBe('own');
    await own.close();
  });

  it('keeps their conversation warm for an hour, which their traffic needs, and gives their key no refusal fallback', async () => {
    const { env: e, ana } = await env({ KEY_ENCRYPTION_KEY: SECRET } as Partial<CoachEnv>);
    await saveKey(e.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'claude-sonnet-5-5' });
    let sent: Record<string, unknown> = {};
    const doFetch = (async (_url: string, init: { body: string }) => {
      sent = JSON.parse(init.body) as Record<string, unknown>;
      return new Response(JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } }), { headers: { 'content-type': 'application/json' } });
    }) as unknown as typeof fetch;
    const rt = await startTurn(e, ana.id, 'telegram', 'smart', { client: (apiKey) => new Anthropic({ apiKey, fetch: doFetch }) });
    await rt.deps.provider.send({ system: 's', context: 'c', messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], tools: [], model: 'claude-sonnet-5-5', maxTokens: 10 });
    expect(JSON.stringify(sent)).toContain('"ttl":"1h"');
    expect(sent).not.toHaveProperty('fallbacks');
    await rt.close();
  });
});

describe('the conversation object, per person', () => {
  const message = (t: string): Inbound => ({ kind: 'message', channel: 'telegram', externalId: '1001', blocks: [{ type: 'text', text: t }], receivedAt: 0 });
  function make(env: Env) {
    const data = new Map<string, unknown>();
    let alarm: number | null = null;
    const storage = {
      get: async (k: string) => structuredClone(data.get(k)),
      put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
      delete: async (k: string) => data.delete(k),
      deleteAll: async () => data.clear(),
      getAlarm: async () => alarm,
      setAlarm: async (t: number) => void (alarm = t),
      deleteAlarm: async () => void (alarm = null),
    };
    return new ConversationObject({ storage } as unknown as DurableObjectState, env as never);
  }
  const anthropicRefuses = (status: number, type: string, message: string) =>
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json' } }));
  const listen = () => {
    const sent: string[] = [];
    registerConnector('telegram', () => ({ send: async (_to, reply) => void sent.push(reply.text) }));
    return sent;
  };

  it('with the AI off for everyone, a person with a key of their own still has the coach; a person without one does not', async () => {
    const sent = listen();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    const bo = await signedInUser(env, 'bo@example.com');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    anthropicRefuses(500, 'api_error', 'down');
    const withKey = make(env);
    await withKey.enqueue(ana.id, message('hello'));
    await withKey.alarm();
    // A turn was started on their key (it failed here, with Anthropic down: that is the point, it was tried), not answered with the AI-off text.
    expect(log.mock.calls.some((c) => String(c[1]) === 'turn_failed' && String(c[2]).includes('"own":true'))).toBe(true);
    expect(sent).not.toContain(AI_OFF_REPLY);
    sent.length = 0;
    const without = make(env);
    await without.enqueue(bo.id, message('hello'));
    await without.alarm();
    expect(sent).toEqual([AI_OFF_REPLY]);
    log.mockRestore();
  });

  it('puts a refused key out of use, says so with a one-time link, and then the person is where they were without it', async () => {
    const sent = listen();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    anthropicRefuses(401, 'authentication_error', 'invalid x-api-key');
    const obj = make(env);
    await obj.enqueue(ana.id, message('hello'));
    await obj.alarm();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Your Anthropic key (…OWN1)');
    expect(sent[0]).toMatch(/https:\/\/mcp\.fitwell\.test\/settings\/key\?t=[A-Za-z0-9_-]{43}/);
    expect(sent[0]).toContain('the chat coach is off for you');
    expect(sent[0]).not.toContain(OWN);
    expect(await keyInfo(env.DB, ana.id)).toMatchObject({ lastError: 'bad_key' });
    expect(await activeKey(env.DB, SECRET, ana.id)).toBeNull();
    // Next message: no longer on their key, and with the AI off that is the fixed reply.
    sent.length = 0;
    await obj.enqueue(ana.id, message('hello again'));
    await obj.alarm();
    expect(sent).toEqual([AI_OFF_REPLY]);
    log.mockRestore();
  });

  it('says the key is out of credit when Anthropic says so, and points at the Console', async () => {
    const sent = listen();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET, COACH_AI: 'on' } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    anthropicRefuses(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.');
    const obj = make(env);
    await obj.enqueue(ana.id, message('hello'));
    await obj.alarm();
    expect(sent[0]).toContain('has no credit left');
    expect(sent[0]).toContain('Anthropic Console');
    // With the AI on for everyone they are back on the free allowance.
    expect(sent[0]).toContain('free daily allowance');
    expect(await keyInfo(env.DB, ana.id)).toMatchObject({ lastError: 'no_credit' });
    log.mockRestore();
  });

  it('does not apply the daily allowance to someone on their own key', async () => {
    const sent = listen();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET, COACH_AI: 'on', COACH_DAILY_MESSAGES: '2', ANTHROPIC_API_KEY: OURS } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    const bo = await signedInUser(env, 'bo@example.com');
    const today = new Date().toISOString().slice(0, 10);
    for (const u of [ana, bo]) await recordUsage(env.DB, u.id, today, usage, 1000, 5, 'claude-sonnet-5-5');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    anthropicRefuses(500, 'api_error', 'down');
    const a = make(env);
    await a.enqueue(ana.id, message('hello'));
    await a.alarm();
    expect(sent).not.toContain(LIMIT_REPLY);
    sent.length = 0;
    const b = make(env);
    await b.enqueue(bo.id, message('hello'));
    await b.alarm();
    expect(sent).toEqual([LIMIT_REPLY]);
    log.mockRestore();
  });

  it('never writes the key, or what the provider said about it, in the log', async () => {
    listen();
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void lines.push(a.map(String).join(' ')));
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    // A provider that echoes the key back in its error text.
    anthropicRefuses(500, 'api_error', `trouble with ${OWN}`);
    const obj = make(env);
    await obj.enqueue(ana.id, message('hello'));
    await obj.alarm();
    expect(lines.some((l) => l.includes('turn_failed'))).toBe(true);
    expect(lines.filter((l) => l.includes('OWN1') || l.includes('ownkeyownkey'))).toEqual([]);
    log.mockRestore();
  });
});

describe('the decision about their key holds through a batch of messages', () => {
  const messageAt = (t: string, n: number): Inbound => ({ kind: 'message', channel: 'telegram', externalId: '1001', blocks: [{ type: 'text', text: t }], receivedAt: n });
  const noAnswer: Inbound = { kind: 'answer', channel: 'telegram', externalId: '1001', yes: false, receivedAt: 1 };
  function make(env: Env) {
    const data = new Map<string, unknown>();
    const storage = {
      get: async (k: string) => structuredClone(data.get(k)),
      put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
      delete: async (k: string) => data.delete(k),
      deleteAll: async () => data.clear(),
      getAlarm: async () => null,
      setAlarm: async () => {},
      deleteAlarm: async () => {},
    };
    return { data, obj: new ConversationObject({ storage } as unknown as DurableObjectState, env as never) };
  }
  /** Anthropic refusing every key, and which keys it was asked with. */
  const refusing = () => {
    const keys: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { headers: Record<string, string> | Headers }) => {
      const h = new Headers(init.headers);
      keys.push(h.get('x-api-key') ?? h.get('authorization')?.replace(/^Bearer /, '') ?? '');
      return new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } });
    });
    return keys;
  };
  const listen = () => {
    const sent: string[] = [];
    registerConnector('telegram', () => ({ send: async (_to, reply) => void sent.push(reply.text) }));
    return sent;
  };
  const enqueueAll = async (obj: ConversationObject, userId: string) => {
    // A message, an answer to nothing (it stands alone), and another message: three groups in one batch.
    for (const item of [messageAt('first', 0), noAnswer, messageAt('second', 2)]) await obj.enqueue(userId, item);
  };

  it('once their key is refused, the messages after it in the same batch are handled as for someone with no key, and never on ours', async () => {
    const sent = listen();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET, ANTHROPIC_API_KEY: OURS } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    const keys = refusing();
    const { obj } = make(env);
    await enqueueAll(obj, ana.id);
    await obj.alarm();
    // One call, on their key. The AI is off for everyone, so what follows is the fixed reply, not a turn on our key.
    expect(keys).toEqual([OWN]);
    expect(sent[0]).toContain('Your Anthropic key (…OWN1)');
    expect(sent.slice(1)).toEqual([AI_OFF_REPLY, AI_OFF_REPLY]);
    log.mockRestore();
  });

  it('and then the daily allowance applies to them, where the AI is on for everyone', async () => {
    const sent = listen();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { env } = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET, ANTHROPIC_API_KEY: OURS, COACH_AI: 'on', COACH_DAILY_MESSAGES: '1' } as unknown as Partial<Env>);
    const ana = await signedInUser(env, 'ana@example.com');
    await recordUsage(env.DB, ana.id, new Date().toISOString().slice(0, 10), usage, 1000, 5, 'claude-sonnet-5-5');
    await saveKey(env.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    const keys = refusing();
    const { obj } = make(env);
    await enqueueAll(obj, ana.id);
    await obj.alarm();
    // Their one turn ran (their own key has no limit) and failed; the next ones are over the allowance, so nothing more is sent to anyone.
    expect(keys).toEqual([OWN]);
    expect(sent.slice(1)).toEqual([LIMIT_REPLY, LIMIT_REPLY]);
    log.mockRestore();
  });

  it('a turn set up for their own key does not run on ours when the key is gone, and one set up for ours ignores their key', async () => {
    const t = createTestEnv({ KEY_ENCRYPTION_KEY: SECRET, ANTHROPIC_API_KEY: OURS } as unknown as Partial<Env>);
    const ana = await signedInUser(t.env, 'ana@example.com');
    const e = t.env as CoachEnv;
    const made: string[] = [];
    const client = (apiKey: string) => (made.push(apiKey), new Anthropic({ apiKey }));
    await expect(startTurn(e, ana.id, 'telegram', 'smart', { use: 'own', client })).rejects.toBeInstanceOf(OwnKeyUnavailable);
    expect(made).toEqual([]);
    await saveKey(e.DB, SECRET, ana.id, { provider: 'anthropic', apiKey: OWN, model: 'auto' });
    const ours = await startTurn(e, ana.id, 'telegram', 'smart', { use: 'ours', client });
    expect([made, ours.source]).toEqual([[OURS], 'ours']);
    await ours.close();
    await markKeyError(e.DB, ana.id, 'bad_key');
    await expect(startTurn(e, ana.id, 'telegram', 'smart', { use: 'own', client })).rejects.toBeInstanceOf(OwnKeyUnavailable);
  });
});

