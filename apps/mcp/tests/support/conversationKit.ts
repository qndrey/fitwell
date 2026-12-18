// A conversation wired up for tests with two tiers: an in-memory store, a scripted model that remembers every request, a recording chat sender, and the
// real tools (the fast tier with its short list, as the Worker builds it).
import { Conversation, emptyState, type ConversationParts, type ConversationState, type ConversationStore, type Inbound } from '../../src/coach/conversation';
import { COACH_SYSTEM } from '../../src/coach/prompt';
import type { Tier } from '../../src/coach/router';
import { FAST_TOOLS, toolboxFor } from '../../src/coach/tools';
import type { Block, ModelErrorKind, ModelProvider, ModelRequest, ModelResponse } from '../../src/coach/types';
import type { CoachReply, MediaRef, Recipient } from '../../src/channels/types';
import { cachedOff } from '../../src/data/offCache';
import { createTestEnv } from './env';
import { offlineOff, signedInUser } from './mcp';

export const HAIKU = 'claude-haiku-5-5';
export const SONNET = 'claude-sonnet-5-5';
export const usage = { inputTokens: 100, cachedInputTokens: 50, cacheWriteTokens: 0, outputTokens: 20 };

export const say = (text: string, model = SONNET): ModelResponse => ({ content: [{ type: 'text', text }], stop: 'end', usage, model });
export const use = (id: string, name: string, input: Record<string, unknown>, text = '', model = SONNET): ModelResponse => ({
  content: [...(text ? [{ type: 'text' as const, text }] : []), { type: 'tool_use', id, name, input }],
  stop: 'tool_use',
  usage,
  model,
});

export class MemoryStore implements ConversationStore {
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

export const tg: Recipient = { channel: 'telegram', externalId: '1001' };
export const text = (t: string, at = 0): Inbound => ({ kind: 'message', ...tg, blocks: [{ type: 'text', text: t }], receivedAt: at });
export const answer = (yes: boolean, id?: string): Inbound => ({ kind: 'answer', ...tg, yes, ...(id ? { id } : {}), receivedAt: 0 });

export async function rig(script: (ModelResponse | Error)[], opts: { routing?: boolean; resolve?: (ref: MediaRef) => Promise<Block[]>; source?: 'ours' | 'own'; classify?: ModelErrorKind; onKeyFailure?: (kind: 'bad_key' | 'no_credit') => Promise<string> } = {}) {
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'coach@example.com');
  const requests: ModelRequest[] = [];
  const started: Tier[] = [];
  const provider: ModelProvider = {
    async send(req) {
      requests.push({ ...req, messages: structuredClone(req.messages) });
      const next = script.shift();
      if (!next) throw new Error('The fake model ran out of script.');
      if (next instanceof Error) throw next;
      return next;
    },
    classifyError: () => opts.classify ?? 'other',
  };
  const store = new MemoryStore();
  const sent: { to: Recipient; reply: CoachReply }[] = [];
  const used: { day: string; tokens: number; cost: number | null; messages: number; model: string }[] = [];
  const parts: ConversationParts = {
    store,
    routing: opts.routing,
    ...(opts.onKeyFailure ? { onKeyFailure: opts.onKeyFailure } : {}),
    startTurn: async (_channel, tier) => {
      started.push(tier);
      const toolbox = await toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} }, tier === 'fast' ? { only: FAST_TOOLS, handOver: true } : {});
      return { deps: { provider, toolbox, model: tier === 'fast' ? HAIKU : SONNET, system: COACH_SYSTEM, context: 'note' }, day: '2026-12-10', ...(opts.source ? { source: opts.source } : {}), classifyError: provider.classifyError, close: () => toolbox.close() };
    },
    sender: () => ({ send: async (to, reply) => void sent.push({ to, reply }), ...(opts.resolve ? { resolve: opts.resolve } : {}) }),
    recordUsage: async (day, u, cost, messages, model) => void used.push({ day, tokens: u.inputTokens, cost, messages, model }),
  };
  return { conv: new Conversation(parts), store, sent, used, requests, started, env, user, script };
}

/** One message in, processed. */
export async function say1(r: Awaited<ReturnType<typeof rig>>, t: string) {
  await r.conv.enqueue(text(t));
  await r.conv.process();
}
