// The Durable Object around Conversation (conversation.ts): one per person, named by their user id, created in the EU jurisdiction so the
// chat history stays in the EU like D1 (get it with conversationFor below, never env.CONVERSATIONS.get directly). SQLite-backed storage.
import { DurableObject } from 'cloudflare:workers';
import { senderFor } from '../channels/registry';
import { recordUsage } from '../data/channels';
import { BATCH_MS, Conversation, emptyState, HISTORY_IDLE_MS, type ConversationState, type ConversationStore, type Inbound } from './conversation';
import { aiOn } from './ai';
import { createKeyToken, keyInfo, keyLink, markKeyError, type KeyInfo } from './keys';
import { limitReply, OwnKeyUnavailable, routingOn, startTurn, type CoachEnv } from './runtime';

/** Messages waiting for the next turn, at most: a flood is dropped rather than kept (a value in storage is limited to 2 MB, and nobody needs 50 messages answered at once). */
export const MAX_INBOX = 50;

class DurableStore implements ConversationStore {
  constructor(private readonly storage: DurableObjectStorage) {}
  async load(): Promise<ConversationState> {
    return (await this.storage.get<ConversationState>('state')) ?? emptyState();
  }
  async save(state: ConversationState): Promise<void> {
    await this.storage.put('state', state);
  }
  async addInbound(item: Inbound): Promise<void> {
    // Read and write without waiting on anything else in between, so two messages arriving together are both kept.
    const inbox = (await this.storage.get<Inbound[]>('inbox')) ?? [];
    if (inbox.length >= MAX_INBOX) return;
    inbox.push(item);
    await this.storage.put('inbox', inbox);
  }
  async takeInbound(): Promise<Inbound[]> {
    const inbox = (await this.storage.get<Inbound[]>('inbox')) ?? [];
    await this.storage.delete('inbox');
    return inbox;
  }
  async hasInbound(): Promise<boolean> {
    return ((await this.storage.get<Inbound[]>('inbox')) ?? []).length > 0;
  }
  async clear(): Promise<void> {
    await this.storage.deleteAll();
  }
}

export class ConversationObject extends DurableObject<CoachEnv> {
  private readonly store = new DurableStore(this.ctx.storage);

  /**
   * `own`: the person's key, when they have one that works (see keys.ts). The chat coach is then there for them whatever COACH_AI says, it runs on their
   * model choice, and their daily allowance does not apply: it is their money.
   */
  private conversation(userId: string, first: KeyInfo | null): Conversation {
    // One decision for the whole batch, and kept true as it goes: whether the coach is there, whether the daily allowance applies and which key a turn
    // runs on all follow `own`. When their key is refused (or gone) during the batch, `own` is dropped at once, so the messages after it are handled as
    // for someone with no key (the coach off, or the allowance), and never quietly on ours without the limit.
    let own = first;
    const env = this.env;
    return new Conversation({
      store: this.store,
      startTurn: async (channel, tier) => {
        try {
          return await startTurn(env, userId, channel, tier, { use: own ? 'own' : 'ours' });
        } catch (e) {
          if (e instanceof OwnKeyUnavailable) own = null;
          throw e;
        }
      },
      get routing() {
        return own ? own.model === 'auto' : routingOn(env);
      },
      get enabled() {
        return own !== null || aiOn(env as { COACH_AI?: string });
      },
      sender: (channel) => senderFor(env, channel),
      limitReply: () => (own ? Promise.resolve(null) : limitReply(env, userId)),
      onKeyFailure: async (kind) => {
        own = null;
        return this.keyFailed(userId, kind);
      },
      recordUsage: (day, usage, cost, messages, model) => recordUsage(env.DB, userId, day, usage, cost, messages, model),
      log: (event, detail) => console.log('coach', event, JSON.stringify(detail)),
    });
  }

  /** Their key was refused: it is not used until it is saved again, and the person is told so with a link to do that. */
  private async keyFailed(userId: string, kind: 'bad_key' | 'no_credit'): Promise<string> {
    await markKeyError(this.env.DB, userId, kind);
    const info = await keyInfo(this.env.DB, userId);
    const link = keyLink(this.env.PUBLIC_URL, await createKeyToken(this.env.DB, userId));
    const which = info ? `Your Anthropic key (…${info.last4})` : 'Your Anthropic key';
    const reason = kind === 'no_credit' ? 'has no credit left. Add credit in the Anthropic Console (Plans & Billing), then save the key again' : 'was not accepted any more (revoked or invalid). Save a working key';
    const after = aiOn(this.env as { COACH_AI?: string }) ? ' Until then I run on the free daily allowance.' : ' Until then the chat coach is off for you.';
    return `${which} ${reason} here: ${link}.${after}`;
  }

  /** A message or an answer from a chat app. Returns at once; the turn runs at the alarm, after a short wait that gathers a burst. */
  async enqueue(userId: string, item: Inbound): Promise<void> {
    await this.ctx.storage.put('userId', userId);
    await this.store.addInbound(item);
    // Not moved later by each message (a long burst must not postpone the answer for ever), but moved earlier when the alarm that is set is the expiry one, days away.
    const at = Date.now() + BATCH_MS;
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }

  override async alarm(): Promise<void> {
    const userId = await this.ctx.storage.get<string>('userId');
    if (!userId) return;
    // A key that has failed (last_error) is not in use: keyInfo shows it, but the turn does not run on it.
    const info = await keyInfo(this.env.DB, userId);
    const own = info && !info.lastError && this.env.KEY_ENCRYPTION_KEY ? info : null;
    const { more } = await this.conversation(userId, own).process();
    if (more) return this.ctx.storage.setAlarm(Date.now() + BATCH_MS);
    // Nothing waiting: the conversation is kept for two days after the last message and then erased (what the privacy notice says), by the next alarm.
    const state = await this.store.load();
    if (!state.updatedAt) return;
    if (Date.now() - state.updatedAt >= HISTORY_IDLE_MS) return this.store.clear();
    await this.ctx.storage.setAlarm(state.updatedAt + HISTORY_IDLE_MS + 1000);
  }

  /** The person's account was deleted: nothing of the conversation is kept. */
  async erase(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.store.clear();
  }
}

/** The one conversation of a person, in the EU jurisdiction. */
export function conversationFor(env: Pick<Env, 'CONVERSATIONS'>, userId: string): DurableObjectStub<ConversationObject> {
  const ns = env.CONVERSATIONS.jurisdiction('eu');
  return ns.get(ns.idFromName(userId)) as DurableObjectStub<ConversationObject>;
}
