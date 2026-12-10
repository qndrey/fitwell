// One person's conversation with the coach, across all their chat apps (T2). Plain logic over injected parts (storage, the model, the
// chat sender), so it runs the same in the Durable Object and in tests; the Durable Object is a thin shell around it (conversationObject.ts).
//
//   enqueue(message)  -> stored; the shell sets a short alarm so a burst of messages ("had rice" / "and chicken" / "about 200 g") is one turn
//   process()         -> at the alarm: takes everything stored, runs the turns one at a time, sends the replies
//
// A person is never handled twice at once: process() does not start while another one runs, and what arrives meanwhile waits in storage.
import { runTurn, declinePending, type PendingConfirm, type TurnDeps, type TurnInput, type TurnResult } from './loop';
import { costMicros } from './pricing';
import type { Block, ModelErrorKind, Msg, Usage } from './types';
import type { Channel, ChannelSender, CoachReply, Recipient } from '../channels/types';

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

export type Inbound = { channel: Channel; externalId: string; receivedAt: number } & ({ kind: 'message'; blocks: Block[] } | { kind: 'answer'; yes: boolean; /** The confirmation it answers (from the button); absent when the app has no buttons. */ id?: string });

export interface ConversationState {
  history: Msg[];
  pending: PendingConfirm | null;
  updatedAt: number;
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
  classifyError(error: unknown): ModelErrorKind;
  close(): Promise<void>;
}

export interface ConversationParts {
  store: ConversationStore;
  startTurn(channel: Channel): Promise<TurnRuntime>;
  sender(channel: Channel): ChannelSender | undefined;
  recordUsage(day: string, usage: Usage, costMicros: number | null): Promise<void>;
  now?(): number;
  log?(event: string, detail: Record<string, unknown>): void;
}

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

/** The history as it is kept: light, at most MAX_HISTORY messages, and starting on a message from the person (never on a tool result without its call). */
export function compact(history: Msg[]): Msg[] {
  let out = history.map(lighten);
  if (out.length > MAX_HISTORY) out = out.slice(out.length - MAX_HISTORY);
  while (out.length && !(out[0]!.role === 'user' && !out[0]!.content.some((b) => b.type === 'tool_result'))) out = out.slice(1);
  return out;
}

type Group = { kind: 'message'; blocks: Block[]; to: Recipient } | { kind: 'answer'; yes: boolean; id?: string; to: Recipient };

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
      } else out.push({ kind: 'message', blocks: [...i.blocks], to });
    } else out.push({ kind: 'answer', yes: i.yes, ...(i.id ? { id: i.id } : {}), to });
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

    let history = state.history;
    let input: TurnInput;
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
      input = { type: 'message', content: g.blocks };
    }

    let runtime: TurnRuntime | undefined;
    const typing = this.startTyping(g.to);
    try {
      runtime = await this.parts.startTurn(g.to.channel);
      const result: TurnResult = await runTurn(runtime.deps, history, input);
      await store.save({ history: compact(result.history), pending: result.type === 'confirm' ? result.pending : null, updatedAt: this.now() });
      await this.parts.recordUsage(runtime.day, result.usage, costMicros(result.model, result.usage));
      this.parts.log?.('turn', { channel: g.to.channel, rounds: result.rounds, model: result.model, input: result.usage.inputTokens, cached: result.usage.cachedInputTokens, output: result.usage.outputTokens });
      await this.reply(g.to, result.type === 'confirm' ? { type: 'confirm', text: result.text, action: result.action, id: result.pending.toolUseId } : { type: 'text', text: result.text });
    } catch (e) {
      const kind = runtime ? runtime.classifyError(e) : 'other';
      this.parts.log?.('turn_failed', { channel: g.to.channel, kind, error: e instanceof Error ? e.message : 'unknown' });
      let text = ERROR_TEXT[kind];
      if (g.kind === 'answer') {
        // The change may already have been made before the model failed: it must not wait for a second yes (that would make it twice).
        await store.save({ history: compact(history.slice(0, -1)), pending: null, updatedAt: this.now() });
        text += ' If you were confirming a change, check whether it went through before asking again.';
      }
      // What the person wrote is not kept when the turn failed: they are told, and can write it again.
      await this.reply(g.to, { type: 'text', text });
    } finally {
      typing.stop();
      await runtime?.close().catch(() => {});
    }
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
