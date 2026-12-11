import type { Usage } from './types';

/** US dollars per million tokens (Anthropic's price list, Nov 2026). Cache reads are cheaper than ordinary input; a five-minute cache write costs 1.25 times it. */
const RATES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

/** What a call cost in millionths of a dollar, or null for a model without a known price (a person's own key on another provider). */
export function costMicros(model: string, u: Usage): number | null {
  const r = RATES[model];
  if (!r) return null;
  return Math.round(u.inputTokens * r.input + u.cacheWriteTokens * r.input * 1.25 + u.cachedInputTokens * r.cacheRead + u.outputTokens * r.output);
}

export const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  cachedInputTokens: a.cachedInputTokens + b.cachedInputTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  outputTokens: a.outputTokens + b.outputTokens,
});

export const noUsage = (): Usage => ({ inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 });

/**
 * What a call is counted as against the daily allowance: its price, or for a model without a known price the dearest one we know. A model that is
 * not in the table must not make the cost limit unreachable.
 */
export const costOrWorstCase = (model: string, u: Usage): number => costMicros(model, u) ?? costMicros('claude-opus-5-5', u)!;
