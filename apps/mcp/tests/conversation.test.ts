// The conversation of one person: batching, one turn at a time, confirmations by answer, history upkeep. In-memory storage, a scripted model,
// the real tools, a recording chat sender.
import { describe, expect, it } from 'vitest';
import { BATCH_MS, compact, Conversation, emptyState, HISTORY_IDLE_MS, MAX_HISTORY, STORED_RESULT_CHARS, type ConversationParts, type ConversationState, type ConversationStore, type Inbound, type InboundBlock } from '../src/coach/conversation';
import { COACH_SYSTEM } from '../src/coach/prompt';
import { toolboxFor } from '../src/coach/tools';
import type { Block, ModelErrorKind, ModelProvider, ModelResponse, ModelRequest, Msg } from '../src/coach/types';
import { MediaError, type CoachReply, type MediaRef, type Recipient } from '../src/channels/types';
import { cachedOff } from '../src/data/offCache';
import { createTestEnv } from './support/env';
import { offlineOff, signedInUser } from './support/mcp';

const usage = { inputTokens: 100, cachedInputTokens: 50, cacheWriteTokens: 0, outputTokens: 20 };
const say = (text: string): ModelResponse => ({ content: [{ type: 'text', text }], stop: 'end', usage, model: 'claude-sonnet-5-5' });
const use = (id: string, name: string, input: Record<string, unknown>, text = ''): ModelResponse => ({
  content: [...(text ? [{ type: 'text' as const, text }] : []), { type: 'tool_use', id, name, input }],
  stop: 'tool_use',
  usage,
  model: 'claude-sonnet-5-5',
});

class MemoryStore implements ConversationStore {
  state: ConversationState = emptyState();
  inbox: Inbound[] = [];
  async load() {
    return structuredClone(this.state);
  }
  async save(s: ConversationState) {
    this.state = structuredClone(s);
  }
  async addInbound(i: Inbound) {
    this.inbox.push(i);
  }
  async takeInbound() {
    return this.inbox.splice(0);
  }
  async hasInbound() {
    return this.inbox.length > 0;
  }
  async clear() {
    this.state = emptyState();
    this.inbox = [];
  }
}

const tg: Recipient = { channel: 'telegram', externalId: '1001' };
const text = (t: string, at = 0, to: Recipient = tg): Inbound => ({ kind: 'message', ...to, blocks: [{ type: 'text', text: t }], receivedAt: at });
const answer = (yes: boolean, id?: string): Inbound => ({ kind: 'answer', ...tg, yes, ...(id ? { id } : {}), receivedAt: 0 });

async function setup(script: (ModelResponse | Error)[], opts: { now?: () => number; classify?: (e: unknown) => ModelErrorKind; resolve?: (ref: MediaRef) => Promise<Block[]>; views?: boolean; limitReply?: () => Promise<string | null> } = {}) {
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'coach@example.com');
  const toolbox = await toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} }, { views: opts.views });
  const requests: ModelRequest[] = [];
  const provider: ModelProvider = {
    async send(req) {
      requests.push({ ...req, messages: structuredClone(req.messages) });
      const next = script.shift();
      if (!next) throw new Error('The fake model ran out of script.');
      if (next instanceof Error) throw next;
      return next;
    },
    classifyError: opts.classify ?? (() => 'other'),
  };
  const store = new MemoryStore();
  const sent: { to: Recipient; reply: CoachReply }[] = [];
  const typed: Recipient[] = [];
  const used: { day: string; tokens: number; cost: number | null; messages: number }[] = [];
  let closed = 0;
  const parts: ConversationParts = {
    store,
    startTurn: async () => ({ deps: { provider, toolbox, model: 'claude-sonnet-5-5', system: COACH_SYSTEM, context: 'note' }, day: '2026-12-10', classifyError: provider.classifyError, close: async () => void closed++ }),
    sender: () => ({ send: async (to, reply) => void sent.push({ to, reply }), typing: async (to) => void typed.push(to), ...(opts.resolve ? { resolve: opts.resolve } : {}) }),
    recordUsage: async (day, u, cost, messages) => void used.push({ day, tokens: u.inputTokens, cost, messages }),
    ...(opts.limitReply ? { limitReply: opts.limitReply } : {}),
    now: opts.now,
  };
  return { conv: new Conversation(parts), store, sent, typed, used, requests, env, user, closed: () => closed };
}

describe('a burst of messages', () => {
  it('is one turn, answered once, where the last message came from', async () => {
    const t = await setup([say('Logged all three.')]);
    await t.conv.enqueue(text('had rice', 1));
    await t.conv.enqueue(text('and chicken', 2));
    await t.conv.enqueue(text('about 200 g', 3, { channel: 'telegram', externalId: '1001' }));
    await t.conv.process();
    expect(t.requests.length).toBe(1);
    const first = t.requests[0]!.messages[0]!;
    expect(first.content.map((b) => (b.type === 'text' ? b.text : ''))).toEqual(['had rice', 'and chicken', 'about 200 g']);
    expect(t.sent).toEqual([{ to: tg, reply: { type: 'text', text: 'Logged all three.' } }]);
    expect(t.typed.length).toBe(1);
  });

  it('is answered in the app the person last wrote from', async () => {
    const t = await setup([say('Hi.')]);
    await t.conv.enqueue(text('hello', 1, { channel: 'whatsapp', externalId: '+4511' }));
    await t.conv.process();
    expect(t.sent[0]!.to).toEqual({ channel: 'whatsapp', externalId: '+4511' });
  });

  it('keeps the exchange as history for the next turn, and records the usage', async () => {
    const t = await setup([say('One.'), say('Two.')]);
    await t.conv.enqueue(text('first'));
    await t.conv.process();
    await t.conv.enqueue(text('second'));
    await t.conv.process();
    expect(t.requests[1]!.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    // 100 input at $2/M + 50 cached at $0.10/M + 20 output at $10/M, per turn.
    expect(t.used).toEqual([{ day: '2026-12-10', tokens: 100, cost: 405, messages: 1 }, { day: '2026-12-10', tokens: 100, cost: 405, messages: 1 }]);
    expect(t.closed()).toBe(2);
  });
});

describe('what the allowance counts', () => {
  it('counts every message of a burst, though they are answered as one turn', async () => {
    const t = await setup([say('Got it.')]);
    for (const w of ['a', 'b', 'c', 'd']) await t.conv.enqueue(text(w));
    await t.conv.process();
    expect(t.requests).toHaveLength(1);
    expect(t.used.map((u) => u.messages)).toEqual([4]);
  });

  it('keeps what the model was paid when the turn then fails, so a failure is not a free retry', async () => {
    const t = await setup([use('a', 'get_profile', {}), new Error('boom')]);
    await t.conv.enqueue(text('hello'));
    await t.conv.process();
    expect(t.sent[0]!.reply).toMatchObject({ type: 'text' });
    // One model call was made and paid for (the second one failed): it is recorded once, priced like any other.
    expect(t.used).toEqual([{ day: '2026-12-10', tokens: 100, cost: 405, messages: 1 }]);
    expect(t.store.state.history).toEqual([]);
  });

  it('records nothing for a turn that failed before the model was called', async () => {
    const t = await setup([new Error('boom')]);
    await t.conv.enqueue(text('hello'));
    await t.conv.process();
    expect(t.used).toEqual([]);
  });

  it('reads at most six photos or voice notes a turn and says so', async () => {
    const seen: string[] = [];
    const t = await setup([say('Looked at six.')], { resolve: async (r) => (seen.push(r.fileId), [{ type: 'image', mediaType: 'image/jpeg', data: 'QUJD' }]) });
    const media = Array.from({ length: 9 }, (_, i) => ({ type: 'media' as const, media: 'photo' as const, fileId: `p${i}` }));
    await t.conv.enqueue({ kind: 'message', ...tg, blocks: media, receivedAt: 0 });
    await t.conv.process();
    expect(seen).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    const sent = t.requests[0]!.messages[0]!.content;
    expect(sent.filter((b) => b.type === 'image')).toHaveLength(6);
    expect(JSON.stringify(sent)).toContain('at most 6 photos or voice notes');
  });
});

describe('the daily allowance', () => {
  it('answers with the limit text and does nothing else: no model, no usage, no history', async () => {
    const t = await setup([], { limitReply: async () => 'Back tomorrow.' });
    await t.conv.enqueue(text('one more'));
    await t.conv.process();
    expect(t.sent).toEqual([{ to: tg, reply: { type: 'text', text: 'Back tomorrow.' } }]);
    expect(t.requests).toEqual([]);
    expect(t.used).toEqual([]);
    expect(t.store.state.history).toEqual([]);
  });

  it('is checked before a photo is fetched or a voice note transcribed, which cost money too', async () => {
    let fetched = 0;
    const t = await setup([], { limitReply: async () => 'Back tomorrow.', resolve: async () => (fetched++, []) });
    await t.conv.enqueue({ kind: 'message', ...tg, blocks: [{ type: 'media', media: 'voice', fileId: 'v', durationS: 5 }], receivedAt: 0 });
    await t.conv.process();
    expect(fetched).toBe(0);
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'Back tomorrow.' });
  });

  it('lets a message through again when the limit no longer applies', async () => {
    let limited: string | null = 'Back tomorrow.';
    const t = await setup([say('Hi.')], { limitReply: async () => limited });
    await t.conv.enqueue(text('first'));
    await t.conv.process();
    limited = null;
    await t.conv.enqueue(text('second'));
    await t.conv.process();
    expect(t.requests).toHaveLength(1);
    expect(JSON.stringify(t.requests[0]!.messages)).toContain('second');
    expect(JSON.stringify(t.requests[0]!.messages)).not.toContain('first');
  });
});

describe('views offered as buttons', () => {
  it('go with the reply the coach writes after calling open_view', async () => {
    const t = await setup([use('v', 'open_view', { view: 'dashboard' }), use('v2', 'open_view', { view: 'lift', exercise: 'squat' }), say('You are up 3 kg on squat this month. The buttons are below.')], { views: true });
    await t.conv.enqueue(text('how is my squat going'));
    await t.conv.process();
    expect(t.sent).toEqual([{ to: tg, reply: { type: 'text', text: 'You are up 3 kg on squat this month. The buttons are below.', views: [{ view: 'dashboard' }, { view: 'lift', query: 'squat' }] } }]);
    // The model was told, in the tool result, that the button is there.
    expect(JSON.stringify(t.requests[1]!.messages)).toContain('will be shown under your reply');
  });

  it('are not offered at all where the app cannot open them', async () => {
    const t = await setup([use('v', 'open_view', { view: 'dashboard' }), say('Sorry, I cannot open that here.')]);
    await t.conv.enqueue(text('show my dashboard'));
    await t.conv.process();
    expect(t.requests[0]!.tools.map((x) => x.name)).not.toContain('open_view');
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'Sorry, I cannot open that here.' });
  });

  it('give a button alone some words', async () => {
    const t = await setup([use('v', 'open_view', { view: 'today' }), { content: [], stop: 'end', usage, model: 'claude-sonnet-5-5' }], { views: true });
    await t.conv.enqueue(text('open today'));
    await t.conv.process();
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'Here you go.', views: [{ view: 'today' }] });
  });
});

describe('photos and voice notes', () => {
  const photo: MediaRef = { type: 'media', media: 'photo', fileId: 'p1' };
  const voice: MediaRef = { type: 'media', media: 'voice', fileId: 'v1', durationS: 5 };
  const withMedia = (blocks: InboundBlock[], at = 0): Inbound => ({ kind: 'message', ...tg, blocks, receivedAt: at });
  const resolve = async (ref: MediaRef): Promise<Block[]> =>
    ref.media === 'photo' ? [{ type: 'image', mediaType: 'image/jpeg', data: 'QUJD' }] : [{ type: 'text', text: '[Voice note, transcribed by machine and possibly inexact] two eggs' }];

  it('are fetched at turn time and read by the model with the words around them', async () => {
    const t = await setup([say('Logged.')], { resolve });
    await t.conv.enqueue(withMedia([{ type: 'text', text: 'my lunch' }, photo]));
    await t.conv.enqueue(withMedia([voice], 1));
    await t.conv.process();
    expect(t.requests[0]!.messages[0]!.content).toEqual([
      { type: 'text', text: 'my lunch' },
      { type: 'image', mediaType: 'image/jpeg', data: 'QUJD' },
      { type: 'text', text: '[Voice note, transcribed by machine and possibly inexact] two eggs' },
    ]);
    expect(t.typed.length).toBe(1);
  });

  it('are not kept in the history as images afterwards', async () => {
    const t = await setup([say('Logged.')], { resolve });
    await t.conv.enqueue(withMedia([photo]));
    await t.conv.process();
    expect(JSON.stringify(t.store.state.history)).not.toContain('QUJD');
    expect(JSON.stringify(t.store.state.history)).toContain('[photo]');
  });

  it('answer with the reason, and no model call, when the only thing sent cannot be used', async () => {
    const t = await setup([], { resolve: async () => { throw new MediaError('That photo is too big (5 MB at most). Send a smaller one.'); } });
    await t.conv.enqueue(withMedia([photo]));
    await t.conv.process();
    expect(t.requests.length).toBe(0);
    expect(t.sent).toEqual([{ to: tg, reply: { type: 'text', text: 'That photo is too big (5 MB at most). Send a smaller one.' } }]);
    expect(t.used).toEqual([]);
  });

  it('let the rest of the message through, with a note, when one file cannot be used', async () => {
    const t = await setup([say('I could not see the photo, but logged the rice.')], { resolve: async (r) => { if (r.media === 'photo') throw new MediaError('That photo is too big.'); return resolve(r); } });
    await t.conv.enqueue(withMedia([{ type: 'text', text: 'had rice' }, photo]));
    await t.conv.process();
    const blocks = t.requests[0]!.messages[0]!.content;
    expect(blocks[0]).toEqual({ type: 'text', text: 'had rice' });
    expect(blocks[1]).toEqual({ type: 'text', text: '[An attachment (photo) could not be read: That photo is too big.]' });
  });

  it('say they could not be read, in general words, when the fetch fails for another reason', async () => {
    const t = await setup([], { resolve: async () => { throw new Error('socket hang up'); } });
    await t.conv.enqueue(withMedia([photo]));
    await t.conv.process();
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'I could not read that file. Try sending it again.' });
    expect(t.requests.length).toBe(0);
  });

  it('are declined by an app that cannot read them', async () => {
    const t = await setup([]);
    await t.conv.enqueue(withMedia([voice]));
    await t.conv.process();
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'I cannot read that kind of message here yet.' });
  });
});

describe('one turn at a time', () => {
  it('does not start a second process() while one runs, and reports that more is waiting', async () => {
    const t = await setup([say('Done.')]);
    await t.conv.enqueue(text('one'));
    const first = t.conv.process();
    // A message and a second alarm arrive while the first turn is still running.
    await t.conv.enqueue(text('two'));
    expect(await t.conv.process()).toEqual({ more: true });
    await first;
    expect(t.requests.length).toBe(1);
  });

  it('says there is more when messages arrived during the turn', async () => {
    const t = await setup([say('Done.')]);
    await t.conv.enqueue(text('one'));
    const p = t.conv.process();
    await t.conv.enqueue(text('late'));
    expect(await p).toEqual({ more: true });
    expect(t.store.inbox.length).toBe(1);
  });
});

describe('changes that wait for an answer', () => {
  const weigh = use('w', 'log_body', { weight_kg: 80, day: '2026-12-01' }, "I'll set 1 Dec to 80 kg. OK?");
  const weights = async (t: Awaited<ReturnType<typeof setup>>) => (await t.env.DB.prepare('SELECT COUNT(*) AS n FROM weights WHERE user_id = ?').bind(t.user.id).first<{ n: number }>('n'))!;

  it('asks, keeps the change between turns, and makes it after a yes', async () => {
    const t = await setup([weigh, say('Done, 80 kg.')]);
    await t.conv.enqueue(text('80 kg on the first'));
    await t.conv.process();
    expect(t.sent[0]!.reply).toEqual({ type: 'confirm', text: "I'll set 1 Dec to 80 kg. OK?", action: 'log body (weight_kg: 80, day: 2026-12-01)', id: 'w' });
    expect(t.store.state.pending?.toolUseId).toBe('w');
    expect(await weights(t)).toBe(0);
    await t.conv.enqueue(answer(true));
    await t.conv.process();
    expect(await weights(t)).toBe(1);
    expect(t.sent[1]!.reply).toEqual({ type: 'text', text: 'Done, 80 kg.' });
    expect(t.store.state.pending).toBeNull();
  });

  it('changes nothing after a no', async () => {
    const t = await setup([weigh, say('Left as it was.')]);
    await t.conv.enqueue(text('80 kg on the first'));
    await t.conv.process();
    await t.conv.enqueue(answer(false));
    await t.conv.process();
    expect(await weights(t)).toBe(0);
    expect(t.store.state.pending).toBeNull();
  });

  it('drops the change when the person writes something else, and the history stays valid', async () => {
    const t = await setup([weigh, say('Sure, what is your goal?')]);
    await t.conv.enqueue(text('80 kg on the first'));
    await t.conv.process();
    await t.conv.enqueue(text('actually, what is my protein goal?'));
    await t.conv.process();
    expect(await weights(t)).toBe(0);
    const msgs = t.requests[1]!.messages;
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'user']);
    expect(msgs[2]!.content[0]).toMatchObject({ type: 'tool_result', toolUseId: 'w', isError: true });
    expect(t.store.state.pending).toBeNull();
  });

  it('says so when an answer arrives with nothing waiting (an old button)', async () => {
    const t = await setup([]);
    await t.conv.enqueue(answer(true));
    await t.conv.process();
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'There is nothing waiting for an answer.' });
    expect(t.requests.length).toBe(0);
  });

  it('ignores a button that belongs to an older question', async () => {
    const t = await setup([weigh]);
    await t.conv.enqueue(text('80 kg on the first'));
    await t.conv.process();
    await t.conv.enqueue(answer(true, 'an-older-question'));
    await t.conv.process();
    expect(await weights(t)).toBe(0);
    expect(t.sent[1]!.reply).toEqual({ type: 'text', text: 'There is nothing waiting for an answer.' });
    // The question is still open for its own button.
    expect(t.store.state.pending?.toolUseId).toBe('w');
  });

  it('forgets a change that waited more than two days', async () => {
    let clock = 1_000;
    const t = await setup([weigh, say('Fresh start.')], { now: () => clock });
    await t.conv.enqueue(text('80 kg'));
    await t.conv.process();
    clock += HISTORY_IDLE_MS + 1;
    await t.conv.enqueue(answer(true));
    await t.conv.process();
    expect(await weights(t)).toBe(0);
    expect(t.sent[1]!.reply).toEqual({ type: 'text', text: 'There is nothing waiting for an answer.' });
  });
});

describe('when the model fails', () => {
  it('tells the person plainly, and keeps nothing of the failed message', async () => {
    const t = await setup([new Error('boom')]);
    await t.conv.enqueue(text('hello'));
    await t.conv.process();
    expect(t.sent[0]!.reply).toEqual({ type: 'text', text: 'Something went wrong on my side. Try again in a moment.' });
    expect(t.store.state.history).toEqual([]);
    expect(t.used).toEqual([]);
  });

  it('says busy for a rate limit', async () => {
    const t = await setup([new Error('429')], { classify: () => 'rate_limited' });
    await t.conv.enqueue(text('hello'));
    await t.conv.process();
    expect((t.sent[0]!.reply as { text: string }).text).toMatch(/busy/);
  });

  it('never leaves a change waiting for a second yes when the turn failed after a yes', async () => {
    const weigh = use('w', 'log_body', { weight_kg: 80, day: '2026-12-01' }, 'OK?');
    const t = await setup([weigh, new Error('boom')]);
    await t.conv.enqueue(text('80 kg'));
    await t.conv.process();
    await t.conv.enqueue(answer(true));
    await t.conv.process();
    expect(t.store.state.pending).toBeNull();
    expect((t.sent[1]!.reply as { text: string }).text).toMatch(/check whether it went through/);
    // The history no longer ends in an unanswered tool call.
    expect(t.store.state.history.at(-1)?.role).not.toBe('assistant');
  });
});

describe('the stored history', () => {
  const u = (t: string): Msg => ({ role: 'user', content: [{ type: 'text', text: t }] });
  const a = (t: string): Msg => ({ role: 'assistant', content: [{ type: 'text', text: t }] });

  it('keeps at most MAX_HISTORY messages and starts on a message from the person', () => {
    const history: Msg[] = [];
    for (let i = 0; i < 60; i++) history.push(i % 2 === 0 ? u(`u${i}`) : a(`a${i}`));
    const out = compact(history);
    expect(out.length).toBeLessThanOrEqual(MAX_HISTORY);
    expect(out[0]!.role).toBe('user');
    expect(out.at(-1)).toEqual(history.at(-1));
  });

  it('never starts on a tool result whose call was cut off', () => {
    const results: Block[] = [{ type: 'tool_result', toolUseId: 'x', text: 'ok' }];
    const history: Msg[] = [u('start'), { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 't', input: {} }] }, { role: 'user', content: results }, a('done'), u('next'), a('fine')];
    for (let cut = 0; cut < history.length; cut++) {
      const out = compact(history.slice(cut));
      if (out.length) {
        expect(out[0]!.role).toBe('user');
        expect(out[0]!.content.some((b) => b.type === 'tool_result')).toBe(false);
      }
    }
  });

  it('swaps photos for a note and cuts large tool results', () => {
    const big = 'x'.repeat(STORED_RESULT_CHARS + 500);
    const out = compact([
      { role: 'user', content: [{ type: 'text', text: 'look' }, { type: 'image', mediaType: 'image/jpeg', data: 'AAAA' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'x', name: 't', input: {} }] },
      { role: 'user', content: [{ type: 'tool_result', toolUseId: 'x', text: big }] },
      a('ok'),
    ]);
    expect(JSON.stringify(out)).not.toContain('AAAA');
    expect(out[0]!.content[1]).toEqual({ type: 'text', text: '[photo]' });
    expect((out[2]!.content[0] as { text: string }).text.length).toBeLessThan(big.length);
  });

  it('starts fresh after two quiet days', async () => {
    let clock = 1_000;
    const t = await setup([say('One.'), say('Two.')], { now: () => clock });
    await t.conv.enqueue(text('first'));
    await t.conv.process();
    clock += HISTORY_IDLE_MS + 1;
    await t.conv.enqueue(text('second'));
    await t.conv.process();
    expect(t.requests[1]!.messages.length).toBe(1);
  });
});

describe('the batching delay', () => {
  it('is short enough to feel instant and long enough to catch a burst', () => {
    expect(BATCH_MS).toBeGreaterThanOrEqual(1000);
    expect(BATCH_MS).toBeLessThanOrEqual(2000);
  });
});
