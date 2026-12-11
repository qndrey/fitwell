// The Durable Object around Conversation (conversation.ts): one per person, named by their user id, created in the EU jurisdiction so the
// chat history stays in the EU like D1 (get it with conversationFor below, never env.CONVERSATIONS.get directly). SQLite-backed storage.
import { DurableObject } from 'cloudflare:workers';
import { senderFor } from '../channels/registry';
import { recordUsage } from '../data/channels';
import { BATCH_MS, Conversation, emptyState, HISTORY_IDLE_MS, type ConversationState, type ConversationStore, type Inbound } from './conversation';
import { aiOn } from './ai';
import { limitReply, routingOn, startTurn, type CoachEnv } from './runtime';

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

  private conversation(userId: string): Conversation {
    return new Conversation({
      store: this.store,
      startTurn: (channel, tier) => startTurn(this.env, userId, channel, tier),
      routing: routingOn(this.env),
      enabled: aiOn(this.env as { COACH_AI?: string }),
      sender: (channel) => senderFor(this.env, channel),
      limitReply: () => limitReply(this.env, userId),
      recordUsage: (day, usage, cost, messages, model) => recordUsage(this.env.DB, userId, day, usage, cost, messages, model),
      log: (event, detail) => console.log('coach', event, JSON.stringify(detail)),
    });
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
    const { more } = await this.conversation(userId).process();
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
