// The free daily allowance of the coach in a chat app (decision 3 in the plan): every answer costs real money on our key, so each person
// gets a day's worth, counted from coach_usage, and a plain "back tomorrow" after it. Checked before anything is sent to the model, so the
// refusal itself costs nothing. (Someone on their own key, T9, is not limited: it is their money.)
import type { UsageDay } from '../data/channels';

export const DEFAULT_DAILY_MESSAGES = 60;
/** One dollar a day, in millionths. */
export const DEFAULT_DAILY_COST_MICROS = 1_000_000;

/**
 * The day the allowance is counted by: the UTC date, the same for everyone and not something a person can move by changing their time zone
 * (a local day would give anyone who sets another zone a fresh allowance).
 */
export const usageDay = (now: Date = new Date()): string => now.toISOString().slice(0, 10);

export interface Limits {
  messages: number;
  costMicros: number;
}

/** COACH_DAILY_MESSAGES and COACH_DAILY_USD override the defaults (plain vars); anything that is not a positive number is ignored. */
export function limitsFrom(env: { COACH_DAILY_MESSAGES?: string; COACH_DAILY_USD?: string }): Limits {
  const positive = (v: string | undefined) => {
    const n = Number(v);
    return v !== undefined && v.trim() !== '' && Number.isFinite(n) && n > 0 ? n : null;
  };
  const usd = positive(env.COACH_DAILY_USD);
  return { messages: Math.floor(positive(env.COACH_DAILY_MESSAGES) ?? DEFAULT_DAILY_MESSAGES), costMicros: usd === null ? DEFAULT_DAILY_COST_MICROS : Math.round(usd * 1_000_000) };
}

export function overLimit(usage: Pick<UsageDay, 'messages' | 'costMicros'>, limits: Limits): 'messages' | 'cost' | null {
  if (usage.messages >= limits.messages) return 'messages';
  if (usage.costMicros >= limits.costMicros) return 'cost';
  return null;
}

/** What the person is told. It does not say which limit it was or how much anything costs. */
export const LIMIT_REPLY = 'That is all the coach can do for you today. It starts again tomorrow. Anything you wrote since was not read, so ask again then.';
