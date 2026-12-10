// The Durable Object shell: the alarm that gathers a burst, erase, and a turn that cannot start. Storage is a Map with the alarm calls.
import { describe, expect, it, vi } from 'vitest';
import { ConversationObject, MAX_INBOX } from '../src/coach/conversationObject';
import { BATCH_MS, HISTORY_IDLE_MS, type Inbound } from '../src/coach/conversation';
import { registerConnector, senderFor } from '../src/channels/registry';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

function fakeStorage() {
  const data = new Map<string, unknown>();
  let alarm: number | null = null;
  return {
    data,
    alarm: () => alarm,
    api: {
      get: async (k: string) => structuredClone(data.get(k)),
      put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
      delete: async (k: string) => data.delete(k),
      deleteAll: async () => data.clear(),
      getAlarm: async () => alarm,
      setAlarm: async (t: number) => void (alarm = t),
      deleteAlarm: async () => void (alarm = null),
    },
  };
}

const message = (t: string): Inbound => ({ kind: 'message', channel: 'telegram', externalId: '1001', blocks: [{ type: 'text', text: t }], receivedAt: 0 });

function make(env: Env) {
  const s = fakeStorage();
  const obj = new ConversationObject({ storage: s.api } as unknown as DurableObjectState, env as never);
  return { s, obj };
}

describe('the conversation object', () => {
  it('sets one alarm for a burst and does not move it with each message', async () => {
    const { env } = createTestEnv();
    const { s, obj } = make(env);
    const before = Date.now();
    await obj.enqueue('u1', message('a'));
    const first = s.alarm()!;
    expect(first).toBeGreaterThanOrEqual(before + BATCH_MS);
    await obj.enqueue('u1', message('b'));
    expect(s.alarm()).toBe(first);
    expect((s.data.get('inbox') as Inbound[]).length).toBe(2);
    expect(s.data.get('userId')).toBe('u1');
  });

  it('answers a turn that cannot start (no API key) without throwing, and empties the inbox', async () => {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'a@example.com');
    const { s, obj } = make(env);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await obj.enqueue(user.id, message('hello'));
    await obj.alarm();
    expect(s.data.get('inbox')).toBeUndefined();
    expect(log.mock.calls.some((c) => String(c[1]) === 'turn_failed' && String(c[2]).includes('ANTHROPIC_API_KEY'))).toBe(true);
    log.mockRestore();
  });

  it('does nothing at an alarm before any message', async () => {
    const { env } = createTestEnv();
    const { obj } = make(env);
    await expect(obj.alarm()).resolves.toBeUndefined();
  });

  it('forgets everything on erase, alarm included', async () => {
    const { env } = createTestEnv();
    const { s, obj } = make(env);
    await obj.enqueue('u1', message('a'));
    await s.api.put('state', { history: [], pending: null, updatedAt: 1 });
    await obj.erase();
    expect(s.data.size).toBe(0);
    expect(s.alarm()).toBeNull();
  });
});

describe('keeping and forgetting the conversation', () => {
  const state = (updatedAt: number) => ({ history: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }], pending: null, updatedAt });

  it('drops messages beyond what can wait for a turn', async () => {
    const { env } = createTestEnv();
    const { s, obj } = make(env);
    for (let i = 0; i < MAX_INBOX + 25; i++) await obj.enqueue('u1', message(`m${i}`));
    expect((s.data.get('inbox') as Inbound[]).length).toBe(MAX_INBOX);
  });

  it('sets an alarm for the expiry after a turn, two days after the last message', async () => {
    const { env } = createTestEnv();
    const { s, obj } = make(env);
    const last = Date.now() - 3_600_000;
    await s.api.put('userId', 'u1');
    await s.api.put('state', state(last));
    await obj.alarm();
    expect(s.alarm()).toBe(last + HISTORY_IDLE_MS + 1000);
    expect(s.data.get('state')).toBeDefined();
  });

  it('erases the conversation at that alarm, and keeps nothing', async () => {
    const { env } = createTestEnv();
    const { s, obj } = make(env);
    await s.api.put('userId', 'u1');
    await s.api.put('state', state(Date.now() - HISTORY_IDLE_MS - 5_000));
    await obj.alarm();
    expect(s.data.size).toBe(0);
  });

  it('does not let the far-off expiry alarm delay the answer to a new message', async () => {
    const { env } = createTestEnv();
    const { s, obj } = make(env);
    await s.api.setAlarm(Date.now() + HISTORY_IDLE_MS);
    const before = Date.now();
    await obj.enqueue('u1', message('hello'));
    expect(s.alarm()!).toBeLessThanOrEqual(before + BATCH_MS + 1000);
  });
});

describe('connector registry', () => {
  it('has no sender until a connector registers, then builds it from the env', () => {
    const { env } = createTestEnv();
    expect(senderFor(env, 'imessage')).toBeUndefined();
    const sender = { send: async () => {} };
    registerConnector('imessage', () => sender);
    expect(senderFor(env, 'imessage')).toBe(sender);
  });
});
