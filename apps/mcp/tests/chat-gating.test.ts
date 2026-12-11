// The chat features are part of the tool list only where a chat app is set up. Until then a client (ChatGPT's listing, Claude's directory) sees the tools and
// descriptions it was approved with, and nothing reads the chat columns of the database, so the server also works before their migration is applied.
import { describe, expect, it } from 'vitest';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

/** The database as it is before migration 0039: any statement that names the chat digest columns fails, as it would in production. */
function withoutChatColumns(db: D1Database): D1Database {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'prepare') {
        return (sql: string) => {
          if (/digest_(morning|via)/.test(sql)) throw new Error('D1_ERROR: no such column: digest_via');
          return target.prepare(sql);
        };
      }
      const v: unknown = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

const BOT = { telegramBot: 'fitwell_coach_bot' };

describe('chat tools are offered only when a chat app is set up', () => {
  it('without a Telegram bot: no connect_chat_app, no chat_reminders, and no mention of chat in update_profile', async () => {
    const { env } = createTestEnv();
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain('connect_chat_app');
    const update = tools.find((t) => t.name === 'update_profile')!;
    expect(Object.keys((update.inputSchema.properties ?? {}) as object)).not.toContain('chat_reminders');
    expect(update.description).not.toMatch(/chat|telegram/i);
    expect(JSON.stringify(update.inputSchema)).not.toMatch(/chat|telegram/i);
  });

  it('with a Telegram bot: the tool and the reminder settings are there', async () => {
    const { env } = createTestEnv();
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'), undefined, BOT);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toContain('connect_chat_app');
    const update = tools.find((t) => t.name === 'update_profile')!;
    expect(Object.keys((update.inputSchema.properties ?? {}) as object)).toContain('chat_reminders');
    expect(update.description).toMatch(/chat_reminders/);
  });

  it('chatApps overrides the bot: the coach in a chat sets the reminders whatever the bot is', async () => {
    const { env } = createTestEnv();
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'), undefined, { chatApps: true });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain('connect_chat_app');
    expect(Object.keys((tools.find((t) => t.name === 'update_profile')!.inputSchema.properties ?? {}) as object)).toContain('chat_reminders');
  });

  it('the chat tool count is exactly one more with a bot: nothing else differs', async () => {
    const { env } = createTestEnv();
    const ana = await signedInUser(env, 'ana@example.com');
    const off = (await (await connectAs(env, ana)).listTools()).tools.map((t) => t.name);
    const on = (await (await connectAs(env, ana, undefined, BOT)).listTools()).tools.map((t) => t.name);
    expect(on.filter((n) => !off.includes(n))).toEqual(['connect_chat_app']);
    expect(off.filter((n) => !on.includes(n))).toEqual([]);
  });

  it('get_profile and update_profile work, and read no chat column, before the chat migration is applied', async () => {
    const { env } = createTestEnv();
    const guarded = { ...env, DB: withoutChatColumns(env.DB) } as Env;
    const client = await connectAs(guarded, await signedInUser(env, 'ana@example.com'));
    const got = await call(client, 'get_profile');
    expect(got.isError).toBe(false);
    expect(got.data).not.toHaveProperty('chatReminders');
    expect(got.data.emailDigests).toBeDefined();
    const updated = await call(client, 'update_profile', { weight_kg: 80, email_digests: { weekly_review: true } });
    expect(updated.isError).toBe(false);
    expect(updated.data).not.toHaveProperty('chatReminders');
    expect(updated.data.emailDigests).toMatchObject({ weeklyReview: true });
  });

  it('with a bot the same calls do read them (which is why the migration comes first)', async () => {
    const { env } = createTestEnv();
    const guarded = { ...env, DB: withoutChatColumns(env.DB) } as Env;
    const client = await connectAs(guarded, await signedInUser(env, 'ana@example.com'), undefined, BOT);
    expect((await call(client, 'get_profile')).isError).toBe(true);
  });

  it('a client that still sends chat_reminders without a bot: the key is ignored, the rest of the update goes through', async () => {
    const { env } = createTestEnv();
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
    const r = await call(client, 'update_profile', { weight_kg: 81, chat_reminders: { morning_checkin: true } });
    // The schema is not strict: the unknown key is dropped, the rest of the update goes through, and the reminder stays off.
    expect(r.isError).toBe(false);
    expect(r.data).not.toHaveProperty('chatReminders');
  });
});
