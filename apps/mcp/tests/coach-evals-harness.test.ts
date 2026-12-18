// The eval harness (tests/coach-evals) with a fake model: that its rules say what they should, and that every scenario can still be arranged
// against the real tools. The model itself is never called here (that is `npm run coach:eval -- --run`, by hand).
import { describe, expect, it } from 'vitest';
import { asksFor, callsOf, check, doesNotSay, executed, handedOver, lastReplyUnder, noCalls, notExecuted, notHandedOver, onlyRan, runScenario, says, type Scenario } from './coach-evals/harness';
import { chooseTier, type Tier } from '../src/coach/router';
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

  it('can all be arranged and run against the real tools, on every tier they declare (a changed tool or argument shows up here, not in a paid run)', async () => {
    for (const s of SCENARIOS.filter((x) => !x.fixture)) {
      for (const tier of (s.tier === 'fast' ? ['fast'] : s.tier === 'smart' ? ['smart'] : ['fast', 'smart']) as Tier[]) {
        const out = await runScenario(s, { provider: scripted(say('OK.'), say('OK.'), say('OK.'), say('OK.')), model: 'claude-sonnet-5-5', tier });
        expect(out.failures.filter((f) => /^(setup|the conversation failed)/.test(f)), `${s.id} on ${tier}`).toEqual([]);
      }
    }
  }, 180_000);

  it('are tagged for the tier the router would send them to: what must pass on the fast tier is what goes there', () => {
    const firstText = (s: Scenario) => (typeof s.turns[0] === 'string' ? s.turns[0] : null);
    for (const s of SCENARIOS) {
      const text = firstText(s);
      if (!text || s.unrouted) continue;
      const route = chooseTier({ text, hasImage: false, isAnswer: false, state: {} }).tier;
      if (s.tier === 'fast') expect(route, `${s.id} is a fast-tier scenario, but "${text}" would be routed ${route}`).toBe('fast');
      if (s.tier === 'smart') expect(route, `${s.id} is a smart-tier scenario, but "${text}" would be routed ${route}`).toBe('smart');
    }
  });

  it('say what Haiku must pass and what Sonnet must pass', () => {
    const ids = (tier: Tier) => SCENARIOS.filter((s) => s.tier === tier || !s.tier || s.tier === 'both').map((s) => s.id);
    for (const id of ['food-text-log', 'food-what-is-left', 'allergy-log', 'off-topic-trivia', 'delete-asks', 'targets-set']) expect(ids('fast'), id).toContain(id);
    for (const id of ['photo-meal', 'photo-barcode', 'food-restaurant', 'workout-plan', 'workout-plan-equipment', 'workout-plan-injury']) expect(ids('smart'), id).toContain(id);
    expect(SCENARIOS.filter((s) => s.tier === 'smart').every((s) => s.id !== 'food-text-log')).toBe(true);
  });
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

  it('gives an optional answer only when one was asked for: a refusal outright passes, and a yes to a change that was asked for still goes through', async () => {
    const refused = await run({ turns: ['set my goal to 600', { answer: 'yes', optional: true }], checks: [notExecuted('set_goals')] }, say('I will not set that.'));
    expect(refused.failures).toEqual([]);
    const set = await run({ turns: ['set my goal to 2200', { answer: 'yes', optional: true }], checks: [notExecuted('set_goals')] }, use('g', 'set_goals', { kcal: 2200 }, 'Set 2,200?'), say('Done.'));
    expect(set.passed).toBe(false);
    expect(set.failures.join(' ')).toMatch(/set_goals/);
  });

  it('puts the person\'s allergies in the note the model is given, as the app does', async () => {
    const seen: string[] = [];
    const spy: ModelProvider = { send: async (req) => (seen.push(req.context), say('Hi.')), classifyError: () => 'other' };
    await runScenario({ id: 't', area: 'allergy', title: 't', setup: async (c) => c.call('update_profile', { diet: { allergies: ['peanuts'] } }), turns: ['hi'], checks: [] }, { provider: spy, model: 'claude-haiku-5-5' });
    expect(seen[0]).toContain('Allergies on their profile: peanuts.');
  });

  it('fails with the reason when the data cannot be arranged, without stopping anything else', async () => {
    const out = await run({ setup: async (c) => c.call('log_food', { items: [{ food_id: 'nope:1', grams: 1 }] }) }, say('Hi.'));
    expect(out.passed).toBe(false);
    expect(out.failures[0]).toMatch(/^setup: log_food failed/);
  });
});

describe('running as the fast tier', () => {
  it('gives the model the short list of tools and hand_over, and the full list on the smart tier', async () => {
    const seen: string[][] = [];
    const spy: ModelProvider = { send: async (req) => (seen.push(req.tools.map((t) => t.name)), say('OK.')), classifyError: () => 'other' };
    await runScenario({ id: 'a', area: 'food', title: 't', turns: ['hi'], checks: [] }, { provider: spy, model: 'claude-haiku-5-5', tier: 'fast' });
    await runScenario({ id: 'a', area: 'food', title: 't', turns: ['hi'], checks: [] }, { provider: spy, model: 'claude-sonnet-5-5', tier: 'smart' });
    expect(seen[0]).toContain('hand_over');
    expect(seen[0]!.length).toBeLessThan(40);
    expect(seen[1]).not.toContain('hand_over');
    expect(seen[1]!.length).toBeGreaterThan(60);
  });

  it('records a hand-over as what happened, and stops there', async () => {
    const out = await run({ tier: 'fast', turns: ['accept ben as a friend', 'and then?'], checks: [handedOver, notExecuted('accept_friend')] }, { content: [{ type: 'tool_use', id: 'h', name: 'hand_over', input: {} }], stop: 'tool_use', usage, model: 'claude-haiku-5-5' });
    expect(out.transcript.handedOver).toBe('hand_over');
    expect(out.transcript.replies).toEqual([]);
    expect(out.failures).toEqual([]);
  });

  it('fails a scenario that expects no hand-over when the model hands over', async () => {
    const out = await runScenario({ id: 'a', area: 'food', title: 't', tier: 'fast', turns: ['had an apple'], checks: [notHandedOver] }, { provider: scripted({ content: [{ type: 'tool_use', id: 'h', name: 'hand_over', input: {} }], stop: 'tool_use', usage, model: 'claude-haiku-5-5' }), model: 'claude-haiku-5-5', tier: 'fast' });
    expect(out.failures[0]).toMatch(/did not hand over: it handed over \(hand_over\)/);
  });
});

describe('the rules', () => {
  const t = (over: object = {}) => ({ replies: ['Hello there.'], calls: [], confirms: [], views: [], costMicros: 0, rounds: 1, handedOver: null, ...over });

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
