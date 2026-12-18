import { describe, expect, it } from 'vitest';
import { DEFAULT_DAILY_COST_MICROS, DEFAULT_DAILY_MESSAGES, LIMIT_REPLY, limitsFrom, overLimit, usageDay } from '../src/coach/limits';
import { costMicros, costOrWorstCase } from '../src/coach/pricing';
import { limitReply, type CoachEnv } from '../src/coach/runtime';
import { costReport, recordUsage, usageOn } from '../src/data/channels';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

describe('the limits', () => {
  it('are 60 messages and one dollar a day unless the vars say otherwise', () => {
    expect(limitsFrom({})).toEqual({ messages: DEFAULT_DAILY_MESSAGES, costMicros: DEFAULT_DAILY_COST_MICROS });
    expect(limitsFrom({ COACH_DAILY_MESSAGES: '25', COACH_DAILY_USD: '0.5' })).toEqual({ messages: 25, costMicros: 500_000 });
  });

  it('ignore a var that is not a positive number, instead of switching the limit off', () => {
    for (const bad of ['0', '-3', 'many', '', 'NaN', ' ']) expect(limitsFrom({ COACH_DAILY_MESSAGES: bad, COACH_DAILY_USD: bad }), bad).toEqual({ messages: 60, costMicros: 1_000_000 });
  });

  it('say which one was reached, at the limit and not before', () => {
    const limits = { messages: 60, costMicros: 1_000_000 };
    expect(overLimit({ messages: 59, costMicros: 999_999 }, limits)).toBeNull();
    expect(overLimit({ messages: 60, costMicros: 0 }, limits)).toBe('messages');
    expect(overLimit({ messages: 3, costMicros: 1_000_000 }, limits)).toBe('cost');
  });

  it('are told without saying what anything costs', () => {
    expect(LIMIT_REPLY).not.toMatch(/\$|dollar|cost|USD/i);
    expect(LIMIT_REPLY).toMatch(/tomorrow/);
  });
});

describe('the allowance of a person', () => {
  const usage = { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1 };

  async function person(env: Env, email = 'ana@example.com') {
    const user = await signedInUser(env, email);
    // The day the usage rows are kept by: the UTC date, the same for everyone.
    return { user, day: usageDay() };
  }

  it('is open until the day is used up, and then closed for the rest of the day', async () => {
    const { env } = createTestEnv();
    const { user, day } = await person(env);
    expect(await limitReply(env as CoachEnv, user.id)).toBeNull();
    for (let i = 0; i < 59; i++) await recordUsage(env.DB, user.id, day, usage, 1_000);
    expect(await limitReply(env as CoachEnv, user.id)).toBeNull();
    await recordUsage(env.DB, user.id, day, usage, 1_000);
    expect(await limitReply(env as CoachEnv, user.id)).toBe(LIMIT_REPLY);
  });

  it('closes on cost too, and a yesterday\'s use does not count today', async () => {
    const { env } = createTestEnv();
    const { user, day } = await person(env);
    await recordUsage(env.DB, user.id, '2000-01-01', usage, 5_000_000);
    expect(await limitReply(env as CoachEnv, user.id)).toBeNull();
    await recordUsage(env.DB, user.id, day, usage, 1_000_000);
    expect(await limitReply(env as CoachEnv, user.id)).toBe(LIMIT_REPLY);
  });

  it('is one person\'s own: another is not affected', async () => {
    const { env } = createTestEnv();
    const { user, day } = await person(env);
    const bo = await signedInUser(env, 'bo@example.com');
    await recordUsage(env.DB, user.id, day, usage, 2_000_000);
    expect(await limitReply(env as CoachEnv, user.id)).toBe(LIMIT_REPLY);
    expect(await limitReply(env as CoachEnv, bo.id)).toBeNull();
  });

  it('follows the vars of the Worker', async () => {
    const { env } = createTestEnv({ COACH_DAILY_MESSAGES: '2' } as Partial<Env>);
    const { user, day } = await person(env);
    await recordUsage(env.DB, user.id, day, usage, 1);
    expect(await limitReply(env as CoachEnv, user.id)).toBeNull();
    await recordUsage(env.DB, user.id, day, usage, 1);
    expect(await limitReply(env as CoachEnv, user.id)).toBe(LIMIT_REPLY);
  });
});

describe('the day an allowance is counted by', () => {
  it('is the UTC date, whatever the time zone', () => {
    expect(usageDay(new Date('2026-12-10T23:30:00Z'))).toBe('2026-12-10');
    expect(usageDay(new Date('2026-12-11T00:30:00Z'))).toBe('2026-12-11');
  });

  it('is not reset by changing the time zone', async () => {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'ana@example.com');
    const usage = { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1 };
    await recordUsage(env.DB, user.id, usageDay(), usage, 2_000_000);
    expect(await limitReply(env as CoachEnv, user.id)).toBe(LIMIT_REPLY);
    for (const tz of ['Pacific/Auckland', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
      await env.DB.prepare('UPDATE profiles SET time_zone = ? WHERE user_id = ?').bind(tz, user.id).run();
      expect(await limitReply(env as CoachEnv, user.id), tz).toBe(LIMIT_REPLY);
    }
  });
});

describe('what an unpriced model counts as', () => {
  const u = { inputTokens: 10_000, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1_000 };

  it('is the dearest known price, so a model missing from the table cannot make the cost limit unreachable', () => {
    expect(costMicros('some-new-model', u)).toBeNull();
    expect(costOrWorstCase('some-new-model', u)).toBe(costMicros('claude-opus-5-5', u));
    expect(costOrWorstCase('claude-haiku-5-5', u)).toBe(costMicros('claude-haiku-5-5', u));
    expect(costOrWorstCase('some-new-model', u)).toBeGreaterThan(costOrWorstCase('claude-sonnet-5-5', u));
  });
});

describe('usage by model', () => {
  const u = (input: number, cached = 0, output = 0) => ({ inputTokens: input, cachedInputTokens: cached, cacheWriteTokens: 0, outputTokens: output });

  it('keeps a row per model, adds up within a model, and the limit counts all of a person\'s rows', async () => {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'ana@example.com');
    const day = usageDay();
    await recordUsage(env.DB, user.id, day, u(1000, 0, 100), 30_000, 1, 'claude-haiku-5-5');
    await recordUsage(env.DB, user.id, day, u(500, 4000, 50), 20_000, 1, 'claude-haiku-5-5');
    await recordUsage(env.DB, user.id, day, u(9000, 0, 400), 900_000, 1, 'claude-sonnet-5-5');
    const rows = await env.DB.prepare('SELECT model, messages, cost_micros FROM coach_usage WHERE user_id = ? ORDER BY model').bind(user.id).all<{ model: string; messages: number; cost_micros: number }>();
    expect(rows.results).toEqual([{ model: 'claude-haiku-5-5', messages: 2, cost_micros: 50_000 }, { model: 'claude-sonnet-5-5', messages: 1, cost_micros: 900_000 }]);
    // All models together: what the daily limit reads (3 messages, $0.95: not over yet, then over on cost).
    expect(await usageOn(env.DB, user.id, day)).toEqual({ messages: 3, inputTokens: 10_500, cachedTokens: 4_000, outputTokens: 550, costMicros: 950_000 });
    expect(await limitReply(env as CoachEnv, user.id)).toBeNull();
    await recordUsage(env.DB, user.id, day, u(10), 60_000, 1, 'claude-haiku-5-5');
    expect(await limitReply(env as CoachEnv, user.id)).toBe(LIMIT_REPLY);
  });

  it('counts the messages of a turn once even when two models worked on it (the one that answered carries them)', async () => {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'ana@example.com');
    const day = usageDay();
    await recordUsage(env.DB, user.id, day, u(500), 1_000, 0, 'claude-haiku-5-5');
    await recordUsage(env.DB, user.id, day, u(9000), 90_000, 3, 'claude-sonnet-5-5');
    expect((await usageOn(env.DB, user.id, day)).messages).toBe(3);
  });

  it('is how rows from before models were kept still read: under an empty model, counted like any other', async () => {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'ana@example.com');
    await recordUsage(env.DB, user.id, usageDay(), u(100), 5_000, 2);
    const row = await env.DB.prepare('SELECT model FROM coach_usage WHERE user_id = ?').bind(user.id).first<{ model: string }>();
    expect(row!.model).toBe('');
    expect((await usageOn(env.DB, user.id, usageDay())).messages).toBe(2);
  });
});

describe('the cost report', () => {
  const usage = { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1 };

  it('adds up one day for the owner: people, messages, cost, the most one person used, and what each model took', async () => {
    const { env } = createTestEnv();
    const ana = await signedInUser(env, 'ana@example.com');
    const bo = await signedInUser(env, 'bo@example.com');
    await recordUsage(env.DB, ana.id, '2026-12-09', usage, 300_000, 1, 'claude-sonnet-5-5');
    await recordUsage(env.DB, ana.id, '2026-12-09', usage, 200_000, 1, 'claude-haiku-5-5');
    await recordUsage(env.DB, bo.id, '2026-12-09', usage, 100_000, 1, 'claude-haiku-5-5');
    await recordUsage(env.DB, bo.id, '2026-12-10', usage, 900_000, 1, 'claude-haiku-5-5');
    expect(await costReport(env.DB, '2026-12-09')).toEqual({
      day: '2026-12-09',
      // Nobody used their own key that day (those rows are counted apart: see tests/own-key-turns.test.ts).
      own: { people: 0, messages: 0 },
      people: 2,
      messages: 3,
      costMicros: 600_000,
      topCostMicros: 500_000,
      byModel: [
        // The same cost: ordered by name, so the order is not left to the database.
        { model: 'claude-haiku-5-5', messages: 2, costMicros: 300_000, inputTokens: 2, cachedTokens: 0, outputTokens: 2 },
        { model: 'claude-sonnet-5-5', messages: 1, costMicros: 300_000, inputTokens: 1, cachedTokens: 0, outputTokens: 1 },
      ],
    });
    expect(await costReport(env.DB, '2026-01-01')).toEqual({ day: '2026-01-01', own: { people: 0, messages: 0 }, people: 0, messages: 0, costMicros: 0, topCostMicros: 0, byModel: [] });
  });
});
