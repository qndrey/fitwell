// One person's conversation with the coach, across all their chat apps (T2). Plain logic over injected parts (storage, the model, the
// chat sender), so it runs the same in the Durable Object and in tests; the Durable Object is a thin shell around it (conversationObject.ts).
//
//   enqueue(message)  -> stored; the shell sets a short alarm so a burst of messages ("had rice" / "and chicken" / "about 200 g") is one turn
//   process()         -> at the alarm: takes everything stored, runs the turns one at a time, sends the replies
//
// A person is never handled twice at once: process() does not start while another one runs, and what arrives meanwhile waits in storage.
import { runTurn, declinePending, type PendingConfirm, type TurnDeps, type TurnInput, type TurnResult } from './loop';
import { addUsage, costOrWorstCase, noUsage } from './pricing';
import { AI_OFF_REPLY } from './ai';
import { chooseTier, nextRouteState, type RouteState, type Tier } from './router';
import type { Block, ModelErrorKind, Msg, Usage } from './types';
import { MediaError, type Channel, type ChannelSender, type CoachReply, type MediaRef, type Recipient } from '../channels/types';

/** Messages this close together are one turn. */
export const BATCH_MS = 1500;
/** Replies are made from the last this-many messages; older ones are in Fitwell's own data, which the tools read. */
export const MAX_HISTORY = 40;
/** A conversation that has been silent this long starts fresh. */
export const HISTORY_IDLE_MS = 48 * 3_600_000;
/** A tool result older than the turn that used it is kept only this long in the stored history. */
export const STORED_RESULT_CHARS = 6_000;
/** "typing…" lasts a few seconds in the apps, so it is repeated this often while a turn runs. */
export const TYPING_EVERY_MS = 4_000;
/** Photos and voice notes read in one turn: a burst of them is one answer, and each costs to fetch, transcribe or read. */
export const MAX_MEDIA_PER_TURN = 6;
/** The fast model is sent only this many of the stored messages (the smart one all of them): a shorter prompt on the turns that are most of the traffic. */
export const FAST_HISTORY = 15;

/** What a message holds when it arrives: words, and photos or voice notes still at the app (MediaRef). */
export type InboundBlock = Block | MediaRef;

export type Inbound = { channel: Channel; externalId: string; receivedAt: number } & ({ kind: 'message'; blocks: InboundBlock[] } | { kind: 'answer'; yes: boolean; /** The confirmation it answers (from the button); absent when the app has no buttons. */ id?: string });

export interface ConversationState {
  history: Msg[];
  pending: PendingConfirm | null;
  updatedAt: number;
  /** What routing remembers between turns (router.ts); absent in a conversation that predates it. */
  route?: RouteState;
}

export const emptyState = (): ConversationState => ({ history: [], pending: null, updatedAt: 0 });

export interface ConversationStore {
  load(): Promise<ConversationState>;
  save(state: ConversationState): Promise<void>;
  addInbound(item: Inbound): Promise<void>;
  /** Everything waiting, oldest first, removed. */
  takeInbound(): Promise<Inbound[]>;
  hasInbound(): Promise<boolean>;
  clear(): Promise<void>;
}

/** What one turn runs on; made fresh per turn because the person's data and clock change. */
export interface TurnRuntime {
  deps: TurnDeps;
  /** The person's local day, for the usage row. */
  day: string;
  /** Whose model is paid for: ours (counted against the person's daily allowance) or the person's own key (their money; never counted against it). Default ours. */
  source?: 'ours' | 'own';
  classifyError(error: unknown): ModelErrorKind;
  close(): Promise<void>;
}

export interface ConversationParts {
  store: ConversationStore;
  /** `tier`: which model and tool set the turn runs on (T10). */
  startTurn(channel: Channel, tier: Tier): Promise<TurnRuntime>;
  /** False when the AI is switched off (COACH_AI): a message that reaches the conversation anyway gets a fixed reply and no model is called. Default on. */
  enabled?: boolean;
  /** False when only one model is set up: everything then runs on the smart tier. */
  routing?: boolean;
  sender(channel: Channel): ChannelSender | undefined;
  /** `messages`: how many of the person's messages this answered (a burst answered as one turn still counts each). */
  recordUsage(day: string, usage: Usage, costMicros: number | null, messages: number, model: string): Promise<void>;
  /**
   * The person's own key was refused (revoked, or no credit): marks it as not working and returns what the person is told, with a link to put it right.
   * Without it the usual 'not available' text is used. Never anything of the key but its last four characters.
   */
  onKeyFailure?(kind: 'bad_key' | 'no_credit'): Promise<string>;
  /** The reply to give instead of a turn when the person has used their allowance for the day, else null. Checked before anything is sent to the model. */
  limitReply?(): Promise<string | null>;
  now?(): number;
  log?(event: string, detail: Record<string, unknown>): void;
}

/** When the model is the person's own, a busy or limited answer is theirs to wait out, and nothing of ours is wrong. */
const OWN_KEY_BUSY = 'Your API key is rate-limited or busy right now. Try again in a minute.';

const ERROR_TEXT: Record<ModelErrorKind, string> = {
  bad_key: 'The coach is not available right now. This is on my side and I have been told.',
  no_credit: 'The coach is not available right now. This is on my side and I have been told.',
  rate_limited: 'The coach is busy right now. Try again in a minute.',
  overloaded: 'The coach is busy right now. Try again in a minute.',
  other: 'Something went wrong on my side. Try again in a moment.',
};

/** Photos only matter in the turn they arrive in, and a stored image would be sent again with every later message. */
function lighten(m: Msg): Msg {
  return {
    role: m.role,
    content: m.content.map((b): Block => {
      if (b.type === 'image') return { type: 'text', text: '[photo]' };
      if (b.type === 'tool_result' && b.text.length > STORED_RESULT_CHARS) return { ...b, text: `${b.text.slice(0, STORED_RESULT_CHARS)}\n[Cut to keep the conversation small.]` };
      return b;
    }),
  };
}

/**
 * The last `max` messages, starting on a message from the person (never on a tool result whose call was cut off), so it is always a conversation
 * a model can read.
 */
export function trimTo(history: Msg[], max: number): Msg[] {
  let out = history.length > max ? history.slice(history.length - max) : history;
  while (out.length && !(out[0]!.role === 'user' && !out[0]!.content.some((b) => b.type === 'tool_result'))) out = out.slice(1);
  return out;
}

/** The history as it is kept: light, and at most MAX_HISTORY messages. */
export const compact = (history: Msg[]): Msg[] => trimTo(history.map(lighten), MAX_HISTORY);

/** `count`: how many messages of the person it holds. */
type Group = { kind: 'message'; blocks: InboundBlock[]; to: Recipient; count: number } | { kind: 'answer'; yes: boolean; id?: string; to: Recipient; count: number };

/** Consecutive messages are one; an answer to a confirmation stands alone. Each group is answered where its last item came from. */
function group(items: Inbound[]): Group[] {
  const out: Group[] = [];
  for (const i of items) {
    const to = { channel: i.channel, externalId: i.externalId };
    const last = out[out.length - 1];
    if (i.kind === 'message') {
      if (last?.kind === 'message') {
        last.blocks.push(...i.blocks);
        last.to = to;
        last.count++;
      } else out.push({ kind: 'message', blocks: [...i.blocks], to, count: 1 });
    } else out.push({ kind: 'answer', yes: i.yes, ...(i.id ? { id: i.id } : {}), to, count: 1 });
  }
  return out;
}

export class Conversation {
  private running = false;
  constructor(private readonly parts: ConversationParts) {}

  private now() {
    return this.parts.now?.() ?? Date.now();
  }

  async enqueue(item: Inbound): Promise<void> {
    await this.parts.store.addInbound(item);
  }

  /** Handles what is waiting. Returns true when more arrived meanwhile, so the shell sets another alarm. */
  async process(): Promise<{ more: boolean }> {
    if (this.running) return { more: true };
    this.running = true;
    try {
      const items = await this.parts.store.takeInbound();
      for (const g of group(items)) await this.handle(g);
    } finally {
      this.running = false;
    }
    return { more: await this.parts.store.hasInbound() };
  }

  private async reply(to: Recipient, reply: CoachReply): Promise<void> {
    const sender = this.parts.sender(to.channel);
    if (!sender) {
      this.parts.log?.('no_sender', { channel: to.channel });
      return;
    }
    try {
      await sender.send(to, reply);
    } catch (e) {
      this.parts.log?.('send_failed', { channel: to.channel, error: e instanceof Error ? e.message : 'unknown' });
    }
  }

  private async handle(g: Group): Promise<void> {
    const { store } = this.parts;
    let state = await store.load();
    // Gone quiet for two days: a fresh start (a waiting confirmation is long stale too).
    if (state.updatedAt && this.now() - state.updatedAt > HISTORY_IDLE_MS) state = emptyState();

    // The AI is off: nothing is read, nothing is sent to a model, and the person is told what the bot can do.
    if (this.parts.enabled === false) {
      await this.reply(g.to, { type: 'text', text: AI_OFF_REPLY });
      return;
    }

    // The day's allowance is used up: said once per message, and nothing is spent on it (not the model, not a photo's download, not a transcript).
    const limited = await this.parts.limitReply?.();
    if (limited) {
      this.parts.log?.('limit', { channel: g.to.channel });
      await this.reply(g.to, { type: 'text', text: limited });
      return;
    }

    let history = state.history;
    let input: TurnInput | undefined;
    if (g.kind === 'answer') {
      // No change waiting, or this button belongs to an older question: nothing is run.
      if (!state.pending || (g.id !== undefined && g.id !== state.pending.toolUseId)) {
        await this.reply(g.to, { type: 'text', text: 'There is nothing waiting for an answer.' });
        return;
      }
      input = { type: 'answer', pending: state.pending, yes: g.yes };
    } else {
      // Something else instead of an answer: the waiting change is dropped, not made.
      if (state.pending) history = declinePending(history, state.pending);
    }

    let runtime: TurnRuntime | undefined;
    // What the models were paid for during this turn, by model, kept even if the turn then fails: a failure must not be a free retry.
    const spentBy = new Map<string, Usage>();
    const onUsage = (u: Usage, m: string) => void spentBy.set(m, addUsage(spentBy.get(m) ?? noUsage(), u));
    const recordSpent = async (day: string, source: 'ours' | 'own') => {
      const entries = [...spentBy];
      spentBy.clear();
      // The message(s) are counted once, on the model that answered (the last one). On the person's own key the row is marked `own:` and costs
      // us nothing: the tokens are kept, but neither the daily allowance nor our cost line counts them.
      for (const [i, [model, usage]] of entries.entries()) {
        const count = i === entries.length - 1 ? g.count : 0;
        if (source === 'own') await this.parts.recordUsage(day, usage, 0, count, `own:${model}`);
        else await this.parts.recordUsage(day, usage, costOrWorstCase(model, usage), count, model);
      }
    };
    let tier: Tier = 'smart';
    const typing = this.startTyping(g.to);
    try {
      let hasImage = false;
      let text = '';
      if (g.kind === 'message') {
        // Photos are fetched and voice notes transcribed now, with "typing…" showing; a file that cannot be used is said so, and the rest goes on.
        const got = await this.resolve(g);
        if (!got.blocks.length) {
          await this.reply(g.to, { type: 'text', text: got.reasons.join(' ') });
          return;
        }
        input = { type: 'message', content: got.blocks };
        hasImage = got.blocks.some((b) => b.type === 'image');
        text = got.blocks.map((b) => (b.type === 'text' ? b.text : '')).join(' ').trim();
      }
      // Which model answers (T10). Decided on the words as the model will read them (a voice note by its transcript).
      const route = this.parts.routing === false ? { tier: 'smart' as const, reason: 'one model' } : chooseTier({ text, hasImage, isAnswer: g.kind === 'answer', state: state.route ?? {} });
      tier = route.tier;
      this.parts.log?.('route', { channel: g.to.channel, tier, reason: route.reason });

      const start = async (t: Tier) => {
        runtime = await this.parts.startTurn(g.to.channel, t);
        return runtime;
      };
      let rt = await start(tier);
      // The fast model is sent the tail of the history; what the turn adds is put back on the whole of it.
      let sent = tier === 'fast' ? trimTo(history, FAST_HISTORY) : history;
      if (!sent.length) sent = history;
      let result: TurnResult = await runTurn({ ...rt.deps, onUsage, escalateOnRefusal: tier === 'fast' }, sent, input!);
      let full = [...history, ...result.history.slice(sent.length)];
      let handedOver = false;
      if (result.type === 'handover') {
        // The fast model passed it on (or refused): the smart one carries on from here, with every tool, and nothing the fast one did is done again.
        handedOver = true;
        this.parts.log?.('handover', { channel: g.to.channel, reason: result.reason });
        await rt.close().catch(() => {});
        tier = 'smart';
        rt = await start('smart');
        result = await runTurn({ ...rt.deps, onUsage }, full, { type: 'continue' });
        full = result.history;
      }
      if (result.type === 'handover') throw new Error('The smart tier cannot hand over.');
      const added = full.slice(history.length);
      await store.save({ history: compact(full), pending: result.type === 'confirm' ? result.pending : null, updatedAt: this.now(), route: nextRouteState(tier, added, hasImage, handedOver) });
      await recordSpent(rt.day, rt.source ?? 'ours');
      this.parts.log?.('turn', { channel: g.to.channel, tier, rounds: result.rounds, model: result.model, input: result.usage.inputTokens, cached: result.usage.cachedInputTokens, output: result.usage.outputTokens });
      await this.reply(g.to, result.type === 'confirm' ? { type: 'confirm', text: result.text, action: result.action, id: result.pending.toolUseId } : { type: 'text', text: result.text, ...(result.views?.length ? { views: result.views } : {}) });
    } catch (e) {
      const live = runtime as TurnRuntime | undefined; // set inside start(), which the compiler cannot follow
      const kind = live ? live.classifyError(e) : 'other';
      const own = live?.source === 'own';
      // On the person's own key the provider's wording is not logged: an error message could hold part of the key. The kind says what went wrong.
      this.parts.log?.('turn_failed', { channel: g.to.channel, tier, kind, own, error: own ? kind : e instanceof Error ? e.message : 'unknown' });
      if (live) await recordSpent(live.day, live.source ?? 'ours').catch(() => {});
      // A fast turn that failed makes the next turn a smart one.
      const route: RouteState | undefined = tier === 'fast' ? { ...(state.route ?? {}), failedFast: true, lastTier: 'fast' } : state.route;
      let text = ERROR_TEXT[kind];
      if (own && (kind === 'rate_limited' || kind === 'overloaded')) text = OWN_KEY_BUSY;
      // Their key was refused: they are told which and given the link to put it right. Never a retry on our key, in the middle of a turn or after it.
      else if (own && (kind === 'bad_key' || kind === 'no_credit') && this.parts.onKeyFailure) text = await this.parts.onKeyFailure(kind).catch(() => text);
      if (g.kind === 'answer') {
        // The change may already have been made before the model failed: it must not wait for a second yes (that would make it twice).
        await store.save({ history: compact(history.slice(0, -1)), pending: null, updatedAt: this.now(), ...(route ? { route } : {}) });
        text += ' If you were confirming a change, check whether it went through before asking again.';
      } else if (tier === 'fast') {
        await store.save({ ...state, route }).catch(() => {});
      }
      // What the person wrote is not kept when the turn failed: they are told, and can write it again.
      await this.reply(g.to, { type: 'text', text });
    } finally {
      typing.stop();
      await (runtime as TurnRuntime | undefined)?.close().catch(() => {});
    }
  }

  /**
   * The message as the model reads it. A photo or voice note that cannot be used becomes a note in the text (so the coach can say so in its own
   * words) when there are other words in the message; when nothing else is left, `blocks` is empty and `reasons` is the answer to the person.
   */
  private async resolve(g: Extract<Group, { kind: 'message' }>): Promise<{ blocks: Block[]; reasons: string[] }> {
    const sender = this.parts.sender(g.to.channel);
    const blocks: Block[] = [];
    const reasons: string[] = [];
    let media = 0;
    for (const b of g.blocks) {
      if (b.type !== 'media') {
        blocks.push(b);
        continue;
      }
      if (++media > MAX_MEDIA_PER_TURN) {
        // Not fetched, not read, not paid for: the model is told, so it can say so.
        if (media === MAX_MEDIA_PER_TURN + 1) blocks.push({ type: 'text', text: `[More attachments were not read: at most ${MAX_MEDIA_PER_TURN} photos or voice notes at a time]` });
        continue;
      }
      try {
        if (!sender?.resolve) throw new MediaError('I cannot read that kind of message here yet.');
        blocks.push(...(await sender.resolve(b)));
      } catch (e) {
        const reason = e instanceof MediaError ? e.message : 'I could not read that file. Try sending it again.';
        if (!(e instanceof MediaError)) this.parts.log?.('media_failed', { channel: g.to.channel, media: b.media, error: e instanceof Error ? e.message : 'unknown' });
        reasons.push(reason);
        blocks.push({ type: 'text', text: `[An attachment (${b.media === 'photo' ? 'photo' : 'voice note'}) could not be read: ${reason}]` });
      }
    }
    // Only notes about failures and nothing the person wrote or sent: no turn, just the reasons.
    const useful = blocks.some((b) => b.type === 'image' || (b.type === 'text' && !b.text.startsWith('[An attachment (')));
    return { blocks: useful ? blocks : [], reasons };
  }

  private startTyping(to: Recipient): { stop(): void } {
    const sender = this.parts.sender(to.channel);
    if (!sender?.typing) return { stop() {} };
    const ping = () => void sender.typing!(to).catch(() => {});
    ping();
    const timer = setInterval(ping, TYPING_EVERY_MS);
    return { stop: () => clearInterval(timer) };
  }
}
