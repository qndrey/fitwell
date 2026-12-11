import { describe, expect, it } from 'vitest';
import { DEFAULT_DAILY_COST_MICROS, DEFAULT_DAILY_MESSAGES, LIMIT_REPLY, limitsFrom, overLimit, usageDay } from '../src/coach/limits';
import { costMicros, costOrWorstCase } from '../src/coach/pricing';
import { limitReply, type CoachEnv } from '../src/coach/runtime';
import { costReport, recordUsage } from '../src/data/channels';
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

describe('the cost report', () => {
  const usage = { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1 };

  it('adds up one day for the owner: people, messages, cost and the most one person used', async () => {
    const { env } = createTestEnv();
    const ana = await signedInUser(env, 'ana@example.com');
    const bo = await signedInUser(env, 'bo@example.com');
    await recordUsage(env.DB, ana.id, '2026-12-09', usage, 300_000);
    await recordUsage(env.DB, ana.id, '2026-12-09', usage, 200_000);
    await recordUsage(env.DB, bo.id, '2026-12-09', usage, 100_000);
    await recordUsage(env.DB, bo.id, '2026-12-10', usage, 900_000);
    expect(await costReport(env.DB, '2026-12-09')).toEqual({ day: '2026-12-09', people: 2, messages: 3, costMicros: 600_000, topCostMicros: 500_000 });
    expect(await costReport(env.DB, '2026-01-01')).toEqual({ day: '2026-01-01', people: 0, messages: 0, costMicros: 0, topCostMicros: 0 });
  });
});
