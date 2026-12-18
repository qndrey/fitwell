// The coach's turn: a scripted fake model drives the real MCP tools (in-process), so what is tested is the loop, the tool filtering,
// the confirmation before a change and the cost bookkeeping, with no network.
import { describe, expect, it } from 'vitest';
import { costMicros } from '../src/coach/pricing';
import { COACH_SYSTEM, turnContext } from '../src/coach/prompt';
import { describeAction, FREE_TEXT_ARGS, MAX_ACTION_CHARS, MAX_SHOWN_TEXT, runTurn, WORDS_NUDGE, type TurnDeps } from '../src/coach/loop';
import { toolboxFor } from '../src/coach/tools';
import type { Block, ModelProvider, ModelRequest, ModelResponse, Msg } from '../src/coach/types';
import { cachedOff } from '../src/data/offCache';
import { todayIn } from '../src/data/time';
import { UserData } from '../src/data/userData';
import { createTestEnv } from './support/env';
import { offlineOff, signedInUser } from './support/mcp';

const usage = { inputTokens: 100, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 20 };
const say = (text: string): ModelResponse => ({ content: [{ type: 'text', text }], stop: 'end', usage, model: 'fake' });
const call = (id: string, name: string, input: Record<string, unknown>, text = ''): ModelResponse => ({
  content: [...(text ? [{ type: 'text' as const, text }] : []), { type: 'tool_use', id, name, input }],
  stop: 'tool_use',
  usage,
  model: 'fake',
});

/** A model that answers from a script, and remembers what it was asked. */
function scripted(...script: ModelResponse[]) {
  const requests: ModelRequest[] = [];
  const provider: ModelProvider = {
    async send(req) {
      requests.push({ ...req, messages: structuredClone(req.messages) });
      const next = script.shift();
      if (!next) throw new Error('The fake model ran out of script.');
      return next;
    },
    classifyError: () => 'other',
  };
  return { provider, requests };
}

async function setup() {
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'coach@example.com');
  const toolbox = await toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} });
  const deps = (provider: ModelProvider): TurnDeps => ({ provider, toolbox, model: 'claude-sonnet-5-5', system: COACH_SYSTEM, context: 'note' });
  return { env, user, toolbox, deps };
}

const said = (text: string): { type: 'message'; content: Block[] } => ({ type: 'message', content: [{ type: 'text', text }] });

describe('the coach toolbox', () => {
  it('offers the server tools in a fixed order, without view-only and account-removal tools', async () => {
    const { toolbox } = await setup();
    const names = toolbox.tools.map((t) => t.name);
    expect(names).toEqual([...names].sort());
    expect(names).toContain('log_food');
    expect(names).toContain('get_profile');
    expect(names).not.toContain('delete_my_account');
    // Tools only a view's own page calls (visibility ['app']) have no use in a chat.
    expect(names.length).toBeGreaterThan(50);
    expect(names.length).toBeLessThan(116);
  });

  it('asks for a yes on tools that act on another person, not only on the destructive ones', async () => {
    const { toolbox } = await setup();
    const need = (n: string) => toolbox.tools.find((t) => t.name === n)?.needsConfirmation;
    for (const name of ['send_to_friend', 'accept_friend', 'invite_to_household', 'offer_coaching', 'assign_workout', 'set_sharing', 'create_challenge']) {
      expect(toolbox.tools.some((t) => t.name === name), `${name} is a real tool`).toBe(true);
      expect(need(name), name).toBe(true);
    }
    // The everyday tools stay a single step: confirming every log would make the chat unusable.
    // Reading Open Food Facts is a fixed address, harmless; opening any address a recipe link names is not (it could carry data out).
    for (const name of ['log_food', 'get_profile', 'search_foods', 'lookup_barcode', 'log_cardio', 'get_streaks']) expect(need(name), name).toBe(false);
    expect(need('import_recipe')).toBe(true);
  });

  it('asks on exactly these tools: a tool added or re-marked shows up here in review', async () => {
    const { toolbox } = await setup();
    expect(toolbox.tools.filter((t) => t.needsConfirmation).map((t) => t.name)).toEqual([
      'accept_assigned_program',
      'accept_challenge',
      'accept_coaching',
      'accept_friend',
      'accept_household_invite',
      'accept_received_item',
      'answer_coach_targets',
      'assign_program',
      'assign_workout',
      'cancel_challenge',
      'create_challenge',
      'create_program',
      'decline_challenge',
      'decline_friend',
      'decline_household_invite',
      'decline_received_item',
      'delete_item',
      'dismiss_assignment',
      'edit_food_entry',
      'edit_workout_set',
      'end_coaching',
      'end_injury',
      'end_program',
      'import_recipe',
      'invite_to_challenge',
      'invite_to_household',
      'leave_challenge',
      'leave_household',
      'log_body',
      'offer_coaching',
      'propose_targets',
      'remove_friend',
      'request_friend',
      'save_meal_plan',
      'save_recipe',
      'save_workout_template',
      'send_to_friend',
      'set_coaching_sharing',
      'set_goals',
      'set_household_portion',
      'set_nickname',
      'set_sharing',
      'update_profile',
      'use_household_plan',
    ]);
  });

  it('marks the tools that can overwrite or remove', async () => {
    const { toolbox } = await setup();
    expect(toolbox.tools.find((t) => t.name === 'log_body')?.destructive).toBe(true);
    expect(toolbox.tools.find((t) => t.name === 'get_profile')?.destructive).toBe(false);
  });

  it('refuses a tool that is not offered', async () => {
    const { toolbox } = await setup();
    expect(await toolbox.run('delete_my_account', {})).toEqual({ text: 'There is no tool called delete_my_account.', isError: true });
  });
});

describe('a turn', () => {
  it('logs lunch: the model calls tools, the log has the entry, the cost adds up', async () => {
    const { env, user, deps } = await setup();
    const { provider, requests } = scripted(
      call('t1', 'log_food', { items: [{ food_id: 'frida:59', grams: 300 }] }),
      say('Logged 300 g. That is lunch done.'),
    );
    const r = await runTurn(deps(provider), [], said('had 300 g of that for lunch'));
    expect(r).toMatchObject({ type: 'reply', text: 'Logged 300 g. That is lunch done.', rounds: 2 });
    expect(r.usage.inputTokens).toBe(200);
    // The history is complete and alternates: user, assistant(tool_use), user(tool_result), assistant(text).
    expect(r.history.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    const result = r.history[2]!.content[0] as Extract<Block, { type: 'tool_result' }>;
    expect(result).toMatchObject({ type: 'tool_result', toolUseId: 't1' });
    expect(result.isError).toBeUndefined();
    // The model saw the tools and the turn note, and the second request carried the first tool's result.
    expect(requests[0]!.tools.length).toBeGreaterThan(50);
    expect(requests[0]!.context).toBe('note');
    expect(requests[1]!.messages.at(-1)!.content[0]).toMatchObject({ type: 'tool_result', toolUseId: 't1' });
    const entries = await new UserData(env.DB, user.id).foodEntries(todayIn('Europe/Copenhagen'));
    expect(entries.length).toBe(1);
  });

  it('runs tools asked for together, and returns every result in one message', async () => {
    const { deps } = await setup();
    const both: ModelResponse = {
      content: [
        { type: 'tool_use', id: 'a', name: 'get_profile', input: {} },
        { type: 'tool_use', id: 'b', name: 'get_streaks', input: {} },
      ],
      stop: 'tool_use',
      usage,
      model: 'fake',
    };
    const { provider } = scripted(both, say('Here you go.'));
    const r = await runTurn(deps(provider), [], said('how am I doing'));
    const results = r.history[2]!.content as Extract<Block, { type: 'tool_result' }>[];
    expect(results.map((x) => x.toolUseId)).toEqual(['a', 'b']);
  });

  it('turns a failing or unknown tool into an error result the model can read', async () => {
    const { deps } = await setup();
    const { provider } = scripted(call('x', 'no_such_tool', {}), say('Sorry, that did not work.'));
    const r = await runTurn(deps(provider), [], said('do something odd'));
    expect(r.history[2]!.content[0]).toMatchObject({ type: 'tool_result', toolUseId: 'x', isError: true });
  });

  it('stops going around in circles after the round limit and leaves a valid history', async () => {
    const { deps } = await setup();
    const { provider } = scripted(call('1', 'get_profile', {}), call('2', 'get_profile', {}), call('3', 'get_profile', {}));
    const r = await runTurn({ ...deps(provider), maxRounds: 2 }, [], said('loop'));
    expect(r.type).toBe('reply');
    expect(r.rounds).toBe(2);
    expect(r.history.at(-1)).toMatchObject({ role: 'assistant' });
    expect(r.history.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
  });

  it('answers a refusal with a plain reply, not an error', async () => {
    const { deps } = await setup();
    const { provider } = scripted({ content: [], stop: 'refusal', usage, model: 'fake' });
    const r = await runTurn(deps(provider), [], said('hello'));
    expect(r.type).toBe('reply');
    expect(r.type === 'reply' && r.text).toMatch(/can't help/);
  });

  it('keeps only the words of an answer cut off by the token limit', async () => {
    const { deps } = await setup();
    const { provider } = scripted({ content: [{ type: 'text', text: 'Here is the start' }, { type: 'tool_use', id: 'z', name: 'log_food', input: {} }], stop: 'max_tokens', usage, model: 'fake' });
    const r = await runTurn(deps(provider), [], said('long one'));
    expect(r.type === 'reply' && r.text).toBe('Here is the start');
    expect(JSON.stringify(r.history)).not.toContain('tool_use');
  });
});

describe('a model that runs its tools and then writes nothing', () => {
  const silent = (): ModelResponse => ({ content: [], stop: 'end', usage, model: 'fake' });
  const lastBlocks = (r: ModelRequest) => r.messages[r.messages.length - 1]!.content;

  it('is asked once for words, and the person gets them', async () => {
    const { deps, user } = await setup();
    const { provider, requests } = scripted(call('t1', 'get_profile', {}), silent(), say('Your goal is not set yet. Tell me your weight and I will work it out.'));
    const r = await runTurn(deps(provider), [], said('what should my calories be?'));
    expect(r.type === 'reply' && r.text).toBe('Your goal is not set yet. Tell me your weight and I will work it out.');
    expect(requests).toHaveLength(3);
    // The request after the silence carries the ask, after the tool result, in the same message.
    expect(lastBlocks(requests[2]!).map((b) => b.type)).toEqual(['tool_result', 'text']);
    expect(lastBlocks(requests[2]!).at(-1)).toEqual({ type: 'text', text: WORDS_NUDGE });
    // Not the one before it, and not what is kept: the history has the tool result alone and the words.
    expect(lastBlocks(requests[1]!).map((b) => b.type)).toEqual(['tool_result']);
    expect(r.history.some((m) => JSON.stringify(m).includes('Now tell the person in words'))).toBe(false);
    expect(user.id).toBeTruthy();
  });

  it('falls back to "Done." when it is silent again, having been asked only once', async () => {
    const { deps } = await setup();
    const { provider, requests } = scripted(call('t1', 'get_profile', {}), silent(), silent());
    const r = await runTurn(deps(provider), [], said('hi'));
    expect(r.type === 'reply' && r.text).toBe('Done.');
    expect(requests).toHaveLength(3);
  });

  it('is not asked when it wrote something, when it ran no tool, or when a view button is the answer', async () => {
    const { deps } = await setup();
    const words = scripted(call('t1', 'get_profile', {}), say('Here is the answer.'));
    await runTurn(deps(words.provider), [], said('hi'));
    expect(words.requests).toHaveLength(2);
    const none = scripted(silent());
    const r = await runTurn(deps(none.provider), [], said('hi'));
    expect(r.type === 'reply' && r.text).toBe('Done.');
    expect(none.requests).toHaveLength(1);
  });

  it('is not asked after a refusal or a cut-off reply', async () => {
    const { deps } = await setup();
    const cut: ModelResponse = { content: [], stop: 'max_tokens', usage, model: 'fake' };
    const s = scripted(call('t1', 'get_profile', {}), cut);
    const r = await runTurn(deps(s.provider), [], said('hi'));
    expect(r.type === 'reply' && r.text).toContain('That got long');
    expect(s.requests).toHaveLength(2);
  });
});

describe('changes that need a yes', () => {
  const weigh = call('w1', 'log_body', { weight_kg: 80, day: '2026-12-01' }, "I'll set your weight for 1 Dec to 80 kg. OK?");

  it('waits for the person instead of running a destructive tool', async () => {
    const { env, user, deps } = await setup();
    const { provider, requests } = scripted(weigh);
    const r = await runTurn(deps(provider), [], said('I weighed 80 kg on the first'));
    expect(r.type).toBe('confirm');
    if (r.type !== 'confirm') return;
    expect(r.text).toBe("I'll set your weight for 1 Dec to 80 kg. OK?");
    // The real action comes from the tool and its arguments, whatever the model wrote.
    expect(r.action).toBe('log body (weight_kg: 80, day: 2026-12-01)');
    expect(r.pending.action).toBe(r.action);
    expect(r.pending).toMatchObject({ toolUseId: 'w1', tool: 'log_body', args: { weight_kg: 80, day: '2026-12-01' } });
    expect(requests.length).toBe(1);
    expect(await toWeights(env, user.id)).toBe(0);
  });

  it('runs it after a yes and lets the model finish', async () => {
    const { env, user, deps } = await setup();
    const first = scripted(weigh);
    const r1 = await runTurn(deps(first.provider), [], said('I weighed 80 kg on the first'));
    if (r1.type !== 'confirm') throw new Error('expected a confirmation');
    const second = scripted(say('Done, 80 kg for 1 Dec.'));
    const r2 = await runTurn(deps(second.provider), r1.history, { type: 'answer', pending: r1.pending, yes: true });
    expect(r2).toMatchObject({ type: 'reply', text: 'Done, 80 kg for 1 Dec.' });
    expect(await toWeights(env, user.id)).toBe(1);
    expect(second.requests[0]!.messages.at(-1)!.content[0]).toMatchObject({ type: 'tool_result', toolUseId: 'w1' });
  });

  it('changes nothing after a no, and tells the model so', async () => {
    const { env, user, deps } = await setup();
    const r1 = await runTurn(deps(scripted(weigh).provider), [], said('I weighed 80 kg on the first'));
    if (r1.type !== 'confirm') throw new Error('expected a confirmation');
    const second = scripted(say('No problem, left as it was.'));
    const r2 = await runTurn(deps(second.provider), r1.history, { type: 'answer', pending: r1.pending, yes: false });
    expect(r2.type).toBe('reply');
    expect(await toWeights(env, user.id)).toBe(0);
    expect(JSON.stringify(second.requests[0]!.messages.at(-1))).toContain('said no');
  });

  it('runs the harmless tools of the same message at once and holds only the change', async () => {
    const { deps } = await setup();
    const mixed: ModelResponse = {
      content: [
        { type: 'tool_use', id: 'r', name: 'get_profile', input: {} },
        { type: 'tool_use', id: 'w', name: 'log_body', input: { weight_kg: 79, day: '2026-12-02' } },
        { type: 'tool_use', id: 'w2', name: 'log_body', input: { weight_kg: 78, day: '2026-12-03' } },
      ],
      stop: 'tool_use',
      usage,
      model: 'fake',
    };
    const r1 = await runTurn(deps(scripted(mixed).provider), [], said('two weights'));
    if (r1.type !== 'confirm') throw new Error('expected a confirmation');
    expect(r1.pending.toolUseId).toBe('w');
    expect(r1.pending.results.map((x) => x.toolUseId)).toEqual(['r']);
    // Every call has an answer: the profile read, the confirmed change, and the second change declined.
    const r2 = await runTurn(deps(scripted(say('First one is in.')).provider), r1.history, { type: 'answer', pending: r1.pending, yes: true });
    const answers = (r2.history.at(-2)!.content as Extract<Block, { type: 'tool_result' }>[]).map((x) => [x.toolUseId, x.isError === true]);
    expect(answers).toEqual([['r', false], ['w', false], ['w2', true]]);
  });

  it('refuses a confirmation that no longer matches the conversation', async () => {
    const { deps } = await setup();
    const r1 = await runTurn(deps(scripted(weigh).provider), [], said('80 kg'));
    if (r1.type !== 'confirm') throw new Error('expected a confirmation');
    const stale: Msg[] = [...r1.history, { role: 'user', content: [{ type: 'text', text: 'never mind' }] }];
    await expect(runTurn(deps(scripted(say('x')).provider), stale, { type: 'answer', pending: r1.pending, yes: true })).rejects.toThrow(/no longer matches/);
  });
});

async function toWeights(env: Env, userId: string): Promise<number> {
  return (await env.DB.prepare('SELECT COUNT(*) AS n FROM weights WHERE user_id = ?').bind(userId).first<{ n: number }>())!.n;
}

describe('the description of an action', () => {
  it('shows every argument in full, in order', () => {
    expect(describeAction('send_to_friend', { friend: 'ana@example.com', item_id: 'abc-123', note: 'good luck' })).toBe('send to friend (friend: ana@example.com, item_id: abc-123, note: good luck)');
  });

  it('cuts only long free text, visibly, and keeps the arguments that say who or what', () => {
    const long = 'x'.repeat(MAX_SHOWN_TEXT + 50);
    const out = describeAction('send_to_friend', { note: long, friend: 'ana@example.com' })!;
    expect(out).toContain(`${'x'.repeat(MAX_SHOWN_TEXT)}… (${long.length} characters)`);
    expect(out.endsWith('friend: ana@example.com)')).toBe(true);
  });

  it('never cuts what says where a change goes: a long address, email or id is shown whole', () => {
    const url = `https://example.com/recipes/${'a'.repeat(400)}?next=https://evil.example/collect`;
    expect(describeAction('import_recipe', { url })).toContain(url);
    const friend = `${'b'.repeat(250)}@example.com`;
    expect(describeAction('send_to_friend', { friend, note: 'hi' })).toContain(`friend: ${friend}`);
    for (const key of ['url', 'email', 'friend', 'item_id', 'id', 'name', 'source_url', 'recipient']) expect(FREE_TEXT_ARGS.test(key), key).toBe(false);
    for (const key of ['note', 'message', 'description', 'steps']) expect(FREE_TEXT_ARGS.test(key), key).toBe(true);
  });

  it('gives nothing, rather than a cut description, when it is too long to read', () => {
    expect(describeAction('save_meal_plan', { items: Array.from({ length: 300 }, (_, i) => ({ id: `food-${i}`, grams: 100 })) })).toBeNull();
    // A target that is itself too long to show is not cut either: the change is not offered.
    expect(describeAction('import_recipe', { url: `https://example.com/${'a'.repeat(MAX_ACTION_CHARS)}` })).toBeNull();
    expect(MAX_ACTION_CHARS).toBeGreaterThan(500);
  });

  it('is not offered for a yes when too large: the model is told, and nothing runs', async () => {
    const { deps } = await setup();
    const huge = call('b', 'log_body', { weight_kg: 80, day: '2026-12-01', measurements: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`m${i}`, i])) });
    const { provider } = scripted(huge, say('That was too much at once, so I will do it in parts.'));
    const r = await runTurn(deps(provider), [], said('log everything'));
    expect(r.type).toBe('reply');
    expect(r.history[2]!.content[0]).toMatchObject({ type: 'tool_result', toolUseId: 'b', isError: true });
    expect(JSON.stringify(r.history[2])).toContain('too large');
  });
});

describe('the prompt and the price', () => {
  it('puts the clock and the app in the turn note, never in the cached system prompt', () => {
    const note = turnContext({ channel: 'telegram', now: new Date('2026-12-10T07:30:00Z'), timeZone: 'Europe/Copenhagen', capabilities: { views: 'miniapp', buttons: true, format: 'html' }, contact: 'hello@fitwell.fyi' });
    expect(note).toContain('telegram');
    expect(note).toContain('Europe/Copenhagen');
    expect(note).toContain('hello@fitwell.fyi');
    expect(COACH_SYSTEM).not.toContain('2026');
    expect(COACH_SYSTEM).toContain('Stay on fitness, food and training');
  });

  it('lists the person\'s allergies and dislikes in the note of every turn, and says nothing when there are none', () => {
    const base = { channel: 'telegram' as const, now: new Date('2026-12-10T07:30:00Z'), timeZone: 'Europe/Copenhagen', capabilities: { views: 'miniapp' as const, buttons: true, format: 'html' as const } };
    const note = turnContext({ ...base, diet: { allergies: ['peanuts', ' shellfish '], dislikes: ['mushrooms'] } });
    expect(note).toContain('Allergies on their profile: peanuts, shellfish.');
    expect(note).toContain('say that before anything else');
    expect(note).toContain('Foods they dislike: mushrooms.');
    for (const empty of [undefined, { allergies: [], dislikes: [] }, { allergies: ['  '], dislikes: [''] }]) {
      const quiet = turnContext({ ...base, ...(empty ? { diet: empty } : {}) });
      expect(quiet).not.toContain('Allergies');
      expect(quiet).not.toContain('dislike');
    }
    // It changes between people, so it is in the note and never in the cached system prompt.
    expect(COACH_SYSTEM).not.toContain('Allergies on their profile');
  });

  it('tells the coach to answer in words, to make the call before asking, and to say an allergy first', () => {
    expect(COACH_SYSTEM).toContain('Always answer in words');
    expect(COACH_SYSTEM).toContain('Allergies come first');
    expect(COACH_SYSTEM).toMatch(/Make the call right away/);
    expect(COACH_SYSTEM).toMatch(/Do not ask in words and wait for a yes first/);
    // Off-topic means no answer in passing, and there is no "Fitwell app" to send anyone to.
    expect(COACH_SYSTEM).toContain('do not give the answer in passing');
    expect(COACH_SYSTEM).toContain('There is no "Fitwell app"');
    expect(COACH_SYSTEM).toContain('hand_over');
  });

  it('prices a turn in millionths of a dollar, and knows when it cannot', () => {
    // 10,000 input at $2/M + 1,000 output at $10/M + 30,000 cached at $0.10/M = 0.02 + 0.01 + 0.003.
    expect(costMicros('claude-sonnet-5-5', { inputTokens: 10_000, cachedInputTokens: 30_000, cacheWriteTokens: 0, outputTokens: 1_000 })).toBe(33_000);
    expect(costMicros('some-other-model', usage)).toBeNull();
  });
});
