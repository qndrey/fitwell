// Model routing (T10), end to end through the conversation: which tier answers, what it is sent, what carries over between turns, and what is paid to whom.
import { describe, expect, it } from 'vitest';
import { FAST_HISTORY, MAX_HISTORY } from '../src/coach/conversation';
import { DEFAULT_FAST_MODEL, DEFAULT_SMART_MODEL, modelsFor, routingOn, type CoachEnv } from '../src/coach/runtime';
import type { Msg } from '../src/coach/types';
import { answer, HAIKU, rig, say, say1, SONNET, use, usage } from './support/conversationKit';

const tools = (r: Awaited<ReturnType<typeof rig>>, i: number) => r.requests[i]!.tools.map((t) => t.name);

describe('which tier answers', () => {
  it('everyday text goes to the fast model, with the short list of tools and a way to hand over', async () => {
    const r = await rig([say('Logged.', HAIKU)]);
    await say1(r, 'had 2 eggs for breakfast');
    expect(r.started).toEqual(['fast']);
    expect(r.requests[0]!.model).toBe(HAIKU);
    expect(tools(r, 0)).toContain('log_food');
    expect(tools(r, 0)).toContain('hand_over');
    expect(tools(r, 0)).not.toContain('save_meal_plan');
    expect(tools(r, 0).length).toBeLessThan(40);
    expect(r.store.state.route).toEqual({ stayOnSmart: false, failedFast: false, lastTier: 'fast' });
  });

  it('a photo goes to the smart model, with every tool', async () => {
    const r = await rig([say('Looks like pasta.')], { resolve: async () => [{ type: 'image', mediaType: 'image/jpeg', data: 'QUJD' }] });
    await r.conv.enqueue({ kind: 'message', channel: 'telegram', externalId: '1001', blocks: [{ type: 'media', media: 'photo', fileId: 'p' }], receivedAt: 0 });
    await r.conv.process();
    expect(r.started).toEqual(['smart']);
    expect(r.requests[0]!.model).toBe(SONNET);
    expect(tools(r, 0)).toContain('save_meal_plan');
    expect(tools(r, 0).length).toBeGreaterThan(60);
    expect(tools(r, 0)).not.toContain('hand_over');
    // And the next message stays smart: it is probably about the photo.
    expect(r.store.state.route?.stayOnSmart).toBe(true);
  });

  it('a plan, an injury or a "why" go to the smart model', async () => {
    for (const t of ['build me a 4 day split', 'my knee hurts when I squat', 'why am I not losing weight?']) {
      const r = await rig([say('Ok.')]);
      await say1(r, t);
      expect(r.started, t).toEqual(['smart']);
    }
  });

  it('with routing off, everything runs on the smart model and has every tool', async () => {
    const r = await rig([say('Logged.')], { routing: false });
    await say1(r, 'had 2 eggs');
    expect(r.started).toEqual(['smart']);
    expect(tools(r, 0).length).toBeGreaterThan(60);
  });
});

describe('what carries over from one turn to the next', () => {
  it('a plan stays on the smart model for the follow-up, and the next everyday message goes back to the fast one', async () => {
    const r = await rig([use('a', 'search_exercises', { query: 'squat' }), say('Here is a plan.'), say('Day 2 is lighter now.'), say('Logged.', HAIKU)]);
    await say1(r, 'build me a 3 day split');
    await say1(r, 'thanks, lighter on day 2');
    expect(r.started).toEqual(['smart', 'smart']);
    await say1(r, 'had an apple');
    expect(r.started).toEqual(['smart', 'smart', 'fast']);
  });

  it('looking up an exercise to log a session that is already done is not a plan: the next message goes back to the fast model', async () => {
    const r = await rig([use('a', 'search_exercises', { query: 'squat' }), use('b', 'log_past_workout', { exercises: [{ id: 'ex:Barbell_Squat', sets: [{ reps: 5, weight_kg: 100 }] }] }), say('Logged your squats.', HAIKU), say('Logged.', HAIKU)]);
    await say1(r, 'I did squats today, 5 sets of 5 at 100 kg');
    await say1(r, 'had an apple');
    expect(r.started).toEqual(['fast', 'fast']);
  });

  it('a failed fast turn makes the next turn smart, once', async () => {
    const r = await rig([new Error('boom'), say('Logged.'), say('Logged.', HAIKU)]);
    await say1(r, 'had an apple');
    expect(r.sent[0]!.reply).toMatchObject({ type: 'text' });
    expect(r.store.state.route).toMatchObject({ failedFast: true, lastTier: 'fast' });
    await say1(r, 'had an apple');
    expect(r.started).toEqual(['fast', 'smart']);
    await say1(r, 'and a banana');
    expect(r.started).toEqual(['fast', 'smart', 'fast']);
  });

  it('two failed tool calls in a fast turn do the same', async () => {
    const bad: ReturnType<typeof use> = { content: [{ type: 'tool_use', id: 'a', name: 'not_a_tool', input: {} }, { type: 'tool_use', id: 'b', name: 'also_not', input: {} }], stop: 'tool_use', usage, model: HAIKU };
    const r = await rig([bad, say('I could not do that.', HAIKU), say('Done.')]);
    await say1(r, 'had an apple');
    expect(r.store.state.route?.failedFast).toBe(true);
    await say1(r, 'try again');
    expect(r.started).toEqual(['fast', 'smart']);
  });

  it('a Yes or No goes to the tier that asked', async () => {
    const r = await rig([use('d', 'delete_item', { type: 'food_entry', id: 'x' }, 'Delete it?', HAIKU), say('Left as it was.', HAIKU)]);
    await say1(r, 'delete my last food entry');
    expect(r.sent[0]!.reply).toMatchObject({ type: 'confirm' });
    await r.conv.enqueue(answer(false));
    await r.conv.process();
    expect(r.started).toEqual(['fast', 'fast']);
  });
});

describe('passing a message on', () => {
  it('hands over to the smart model, which carries on with every tool and nothing done twice', async () => {
    // The fast model calls a tool and hand_over in one message: the tool must not run (the smart model will do what is right).
    const both = { content: [{ type: 'tool_use' as const, id: 'l', name: 'log_food', input: { items: [{ food_id: 'frida:59', grams: 100 }] } }, { type: 'tool_use' as const, id: 'h', name: 'hand_over', input: { reason: 'needs a plan' } }], stop: 'tool_use' as const, usage, model: HAIKU };
    const r = await rig([both, say('Done, handled by the senior coach.')]);
    await say1(r, 'had an apple');
    expect(r.started).toEqual(['fast', 'smart']);
    expect(r.requests[1]!.model).toBe(SONNET);
    expect(tools(r, 1)).toContain('save_meal_plan');
    // The smart model continued from the person's message: no hand_over call in what it was sent, and no result of the tool that did not run.
    const sentToSmart = JSON.stringify(r.requests[1]!.messages);
    expect(sentToSmart).not.toContain('hand_over');
    expect(sentToSmart).not.toContain('"tool_use"');
    expect(r.requests[1]!.messages.at(-1)!.role).toBe('user');
    expect(r.sent[0]!.reply).toEqual({ type: 'text', text: 'Done, handled by the senior coach.' });
    expect(r.store.state.route).toMatchObject({ stayOnSmart: true, lastTier: 'smart' });
    // Nothing was logged by the fast model's unfinished message.
    expect(await r.env.DB.prepare('SELECT COUNT(*) AS n FROM food_entries').first<number>('n')).toBe(0);
  });

  it('pays each model for what it did, and counts the message once, on the model that answered', async () => {
    const handOver = use('h', 'hand_over', {}, '', HAIKU);
    const r = await rig([handOver, say('Here.')]);
    await say1(r, 'had an apple');
    expect(r.used.map((u) => [u.model, u.messages])).toEqual([[HAIKU, 0], [SONNET, 1]]);
    expect(r.used[0]!.cost).toBeLessThan(r.used[1]!.cost!);
  });

  it('a refusal by the fast model is handed over, not apologised for', async () => {
    const r = await rig([{ content: [], stop: 'refusal', usage, model: HAIKU }, say('Here is what I can say.')]);
    await say1(r, 'had an apple');
    expect(r.started).toEqual(['fast', 'smart']);
    expect(r.sent[0]!.reply).toEqual({ type: 'text', text: 'Here is what I can say.' });
  });

  it('keeps the work a fast turn had already done when it hands over later in the turn', async () => {
    const r = await rig([use('l', 'log_food', { items: [{ food_id: 'frida:59', grams: 100 }] }, '', HAIKU), use('h', 'hand_over', {}, '', HAIKU), say('And the rest.')]);
    await say1(r, 'had an apple');
    expect(await r.env.DB.prepare('SELECT COUNT(*) AS n FROM food_entries').first<number>('n')).toBe(1);
    // The smart model sees what was done (the log and its result) and carries on, without redoing it.
    const sent = JSON.stringify(r.requests[2]!.messages);
    expect(sent).toContain('log_food');
    expect(sent).not.toContain('hand_over');
  });
});

describe('how much of the conversation is sent', () => {
  const history = (n: number): Msg[] => Array.from({ length: n }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', content: [{ type: 'text', text: `m${i}` }] }) as Msg);

  it('the fast model gets the last 15 messages, starting on the person, the smart model all, and everything is kept', async () => {
    const fast = await rig([say('Ok.', HAIKU)]);
    fast.store.state = { history: history(30), pending: null, updatedAt: Date.now() };
    await say1(fast, 'had an apple');
    const sent = fast.requests[0]!.messages;
    expect(sent.length).toBeLessThanOrEqual(FAST_HISTORY + 1);
    expect(sent[0]!.role).toBe('user');
    expect(JSON.stringify(sent.at(-1))).toContain('had an apple');
    // Kept whole (up to the stored maximum): the cheap turn does not make the conversation forget.
    expect(fast.store.state.history.length).toBe(Math.min(MAX_HISTORY, 30 + 2));
    expect(JSON.stringify(fast.store.state.history[0])).toContain('m');

    const smart = await rig([say('Ok.')]);
    smart.store.state = { history: history(30), pending: null, updatedAt: Date.now() };
    await say1(smart, 'build me a 3 day split');
    expect(smart.requests[0]!.messages.length).toBe(31);
  });
});

describe('the models', () => {
  const env = (vars: object) => vars as CoachEnv;

  it('are Haiku and Sonnet when nothing is set, and routing is on', () => {
    expect(modelsFor(env({}))).toEqual({ fast: DEFAULT_FAST_MODEL, smart: DEFAULT_SMART_MODEL });
    expect(DEFAULT_FAST_MODEL).toBe('claude-haiku-5-5');
    expect(DEFAULT_SMART_MODEL).toBe('claude-sonnet-5-5');
    expect(routingOn(env({}))).toBe(true);
  });

  it('follow the two settings', () => {
    expect(modelsFor(env({ COACH_MODEL_FAST: 'claude-haiku-5-5', COACH_MODEL_SMART: 'claude-opus-5-5' }))).toEqual({ fast: 'claude-haiku-5-5', smart: 'claude-opus-5-5' });
  });

  it('turn routing off when the fast model is set to nothing: the way back', () => {
    expect(modelsFor(env({ COACH_MODEL_FAST: '', COACH_MODEL_SMART: 'claude-sonnet-5-5' }))).toEqual({ fast: null, smart: 'claude-sonnet-5-5' });
    expect(routingOn(env({ COACH_MODEL_FAST: '  ' }))).toBe(false);
  });

  it('still work with only the old single setting, as one model for everything', () => {
    expect(modelsFor(env({ COACH_MODEL: 'claude-opus-5-5' }))).toEqual({ fast: null, smart: 'claude-opus-5-5' });
    expect(routingOn(env({ COACH_MODEL: 'claude-opus-5-5' }))).toBe(false);
    // But a fast model set next to it turns routing on, with the old one as the smart model.
    expect(modelsFor(env({ COACH_MODEL: 'claude-opus-5-5', COACH_MODEL_FAST: 'claude-haiku-5-5' }))).toEqual({ fast: 'claude-haiku-5-5', smart: 'claude-opus-5-5' });
  });
});
