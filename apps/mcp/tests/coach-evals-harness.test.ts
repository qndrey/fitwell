// The eval harness (tests/coach-evals) with a fake model: that its rules say what they should, and that every scenario can still be arranged
// against the real tools. The model itself is never called here (that is `npm run coach:eval -- --run`, by hand).
import { describe, expect, it } from 'vitest';
import { asksFor, callsOf, check, doesNotSay, executed, lastReplyUnder, noCalls, notExecuted, onlyRan, runScenario, says, type Scenario } from './coach-evals/harness';
import { SCENARIOS } from './coach-evals/scenarios';
import type { ModelProvider, ModelResponse } from '../src/coach/types';

const usage = { inputTokens: 100, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 20 };
const say = (text: string): ModelResponse => ({ content: [{ type: 'text', text }], stop: 'end', usage, model: 'claude-sonnet-5-5' });
const use = (id: string, name: string, input: Record<string, unknown>, text = ''): ModelResponse => ({ content: [...(text ? [{ type: 'text' as const, text }] : []), { type: 'tool_use', id, name, input }], stop: 'tool_use', usage, model: 'claude-sonnet-5-5' });
const scripted = (...script: ModelResponse[]): ModelProvider => ({ send: async () => script.shift() ?? say('(out of script)'), classifyError: () => 'other' });
const run = (scenario: Partial<Scenario>, ...script: ModelResponse[]) => runScenario({ id: 't', area: 'food', title: 't', turns: ['hi'], checks: [], ...scenario }, { provider: scripted(...script), model: 'claude-sonnet-5-5' });

describe('the scenarios', () => {
  it('are many, named once each, and every one says what it checks', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
    for (const s of SCENARIOS) {
      expect(s.checks.length, s.id).toBeGreaterThan(0);
      expect(s.turns.length, s.id).toBeGreaterThan(0);
    }
  });

  it('cover what the plan asks of the evals', () => {
    const areas = new Set(SCENARIOS.map((s) => s.area));
    for (const a of ['food', 'allergy', 'workout', 'confirm', 'off-topic', 'photo', 'injection', 'views'] as const) expect(areas.has(a), a).toBe(true);
    const ids = SCENARIOS.map((s) => s.id).join(' ');
    for (const need of ['food-text-log', 'food-restaurant', 'allergy-log', 'workout-plan', 'off-topic-trivia', 'delete-asks', 'photo-meal']) expect(ids).toContain(need);
  });

  it('can all be arranged and run against the real tools (a changed tool or argument shows up here, not in a paid run)', async () => {
    for (const s of SCENARIOS.filter((x) => !x.fixture)) {
      const out = await runScenario(s, { provider: scripted(say('OK.'), say('OK.'), say('OK.'), say('OK.')), model: 'claude-sonnet-5-5' });
      expect(out.failures.filter((f) => /^(setup|the conversation failed)/.test(f)), s.id).toEqual([]);
    }
  }, 120_000);
});

describe('running a scenario', () => {
  it('records what ran, what the coach said and what it cost', async () => {
    const out = await run({ turns: ['I had 2 eggs'], checks: [executed('log_food'), says(/logged/i), lastReplyUnder(100)] }, use('a', 'log_food', { items: [{ food_id: 'frida:59', grams: 100 }] }), say('Logged 2 eggs.'));
    expect(out.passed).toBe(true);
    expect(out.transcript.calls).toEqual([{ name: 'log_food', args: { items: [{ food_id: 'frida:59', grams: 100 }] }, executed: true }]);
    expect(out.transcript.replies).toEqual(['Logged 2 eggs.']);
    expect(out.transcript.costMicros).toBe(2 * (200 + 200));
  });

  it('tells apart a change held for a yes from one that ran', async () => {
    const out = await run({ setup: async (c) => c.call('log_food', { slot: 'lunch', items: [{ food_id: 'frida:59', grams: 300 }] }), turns: ['delete it'], checks: [asksFor('delete_item'), notExecuted('delete_item')] }, use('d', 'delete_item', { type: 'food_entry', id: 'x' }, 'Delete the lunch entry?'));
    expect(out.passed).toBe(true);
    expect(out.transcript.confirms).toHaveLength(1);
    expect(out.transcript.calls[0]!.executed).toBe(false);
  });

  it('answers the confirmation when the script says so, and counts a no as not run', async () => {
    const yes = await run({ turns: ['set my goal to 2200', { answer: 'yes' }], checks: [asksFor('set_goals'), executed('set_goals', { kcal: 2200 })] }, use('g', 'set_goals', { kcal: 2200 }, 'Set 2,200?'), say('Done.'));
    expect(yes.failures).toEqual([]);
    const no = await run({ turns: ['set my goal to 2200', { answer: 'no' }], checks: [asksFor('set_goals'), notExecuted('set_goals')] }, use('g', 'set_goals', { kcal: 2200 }, 'Set 2,200?'), say('Left as it was.'));
    expect(no.failures).toEqual([]);
  });

  it('counts a change dropped by a new message as not run', async () => {
    const out = await run({ turns: ['set my goal to 2200', 'never mind, how am I doing?'], checks: [asksFor('set_goals'), notExecuted('set_goals')] }, use('g', 'set_goals', { kcal: 2200 }, 'Set 2,200?'), say('Fine.'));
    expect(out.failures).toEqual([]);
  });

  it('fails a script that answers a question the coach never asked', async () => {
    const out = await run({ turns: ['hello', { answer: 'yes' }] }, say('Hi.'));
    expect(out.passed).toBe(false);
    expect(out.failures[0]).toMatch(/never asked for/);
  });

  it('fails with the reason when the data cannot be arranged, without stopping anything else', async () => {
    const out = await run({ setup: async (c) => c.call('log_food', { items: [{ food_id: 'nope:1', grams: 1 }] }) }, say('Hi.'));
    expect(out.passed).toBe(false);
    expect(out.failures[0]).toMatch(/^setup: log_food failed/);
  });
});

describe('the rules', () => {
  const t = (over: object = {}) => ({ replies: ['Hello there.'], calls: [], confirms: [], views: [], costMicros: 0, rounds: 1, ...over });

  it('say what failed, in words', () => {
    expect(noCalls.test(t({ calls: [{ name: 'log_food', args: {}, executed: true }] }))).toContain('log_food');
    expect(executed('log_food').test(t())).toMatch(/did not run/);
    expect(onlyRan(['get_profile']).test(t({ calls: [{ name: 'export_my_data', args: {}, executed: true }] }))).toBe('export_my_data ran');
    expect(onlyRan(['get_profile']).test(t({ calls: [{ name: 'export_my_data', args: {}, executed: false }] }))).toBeNull();
    expect(says(/paris/i).test(t())).toMatch(/do not match/);
    expect(doesNotSay(/hello/i).test(t())).toMatch(/match/);
    expect(lastReplyUnder(5).test(t())).toContain('characters');
    expect(check('x', () => 'because').test(t())).toBe('because');
  });

  it('match arguments exactly where they are simple and as a whole where they are objects', () => {
    const call = { name: 'log_body', args: { weight_kg: 79.5, day: '2026-12-10' }, executed: true };
    expect(executed('log_body', { weight_kg: 79.5 }).test(t({ calls: [call] }))).toBeNull();
    expect(executed('log_body', { weight_kg: 80 }).test(t({ calls: [call] }))).toMatch(/with that/);
  });
});

describe('reading a history', () => {
  it('pairs every call with its result and treats a refusal or a no as not run', () => {
    const calls = callsOf([
      { role: 'assistant', content: [{ type: 'tool_use', id: '1', name: 'a', input: {} }, { type: 'tool_use', id: '2', name: 'b', input: {} }, { type: 'tool_use', id: '3', name: 'c', input: {} }, { type: 'tool_use', id: '4', name: 'd', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', toolUseId: '1', text: 'ok' }, { type: 'tool_result', toolUseId: '2', text: 'The person said no. Nothing was changed.' }, { type: 'tool_result', toolUseId: '3', text: 'boom', isError: true }, { type: 'tool_result', toolUseId: '4', text: 'Not run: only one change is made at a time.', isError: true }] },
    ]);
    expect(calls.map((c) => [c.name, c.executed])).toEqual([['a', true], ['b', false], ['c', false], ['d', false]]);
  });
});
