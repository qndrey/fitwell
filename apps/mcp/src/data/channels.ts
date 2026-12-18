// Chat apps (T2): who is who in each app, the one-time codes that link them, the messages already handled, and what the coach used.
// Account-level queries (like users.ts): the coach looks a person up by their app account before it knows who they are.
import { randomToken, sha256 } from '../auth/secrets';
import type { Usage } from '../coach/types';

export type Channel = 'telegram' | 'whatsapp' | 'imessage';
export const CHANNELS: readonly Channel[] = ['telegram', 'whatsapp', 'imessage'];

export interface ChannelIdentity {
  id: string;
  userId: string;
  channel: Channel;
  externalId: string;
  displayName: string | null;
  linkedAt: number;
  lastInboundAt: number | null;
  notify: boolean;
}

interface Row {
  id: string;
  user_id: string;
  channel: Channel;
  external_id: string;
  display_name: string | null;
  linked_at: number;
  last_inbound_at: number | null;
  notify: number;
}

const toIdentity = (r: Row): ChannelIdentity => ({ id: r.id, userId: r.user_id, channel: r.channel, externalId: r.external_id, displayName: r.display_name, linkedAt: r.linked_at, lastInboundAt: r.last_inbound_at, notify: r.notify === 1 });

export const LINK_TOKEN_TTL_MS = 15 * 60_000;
/** Handled-message rows are kept this long: apps retry a webhook within hours, never weeks. */
export const INBOX_KEEP_MS = 7 * 86_400_000;

export async function findIdentity(db: D1Database, channel: Channel, externalId: string): Promise<ChannelIdentity | null> {
  const r = await db.prepare('SELECT * FROM channel_identities WHERE channel = ? AND external_id = ?').bind(channel, externalId).first<Row>();
  return r ? toIdentity(r) : null;
}

export async function identitiesOf(db: D1Database, userId: string): Promise<ChannelIdentity[]> {
  const { results } = await db.prepare('SELECT * FROM channel_identities WHERE user_id = ? ORDER BY linked_at').bind(userId).all<Row>();
  return results.map(toIdentity);
}

/**
 * Links a chat account to a person. One account belongs to one person and a person has one account per app, so an earlier link on
 * either side is replaced. Returns the person who lost the account, if there was one, and the chat this person had before in the same app
 * (`replaced`, so it can be told it is no longer linked).
 */
export async function linkIdentity(db: D1Database, userId: string, channel: Channel, externalId: string, displayName: string | null, now = Date.now()): Promise<{ identity: ChannelIdentity; previousOwner: string | null; replaced: ChannelIdentity | null }> {
  const before = await findIdentity(db, channel, externalId);
  const previousOwner = before && before.userId !== userId ? before.userId : null;
  // The chat this person had in the same app before: it is no longer theirs, and its owner can be told.
  const own = (await identitiesOf(db, userId)).find((i) => i.channel === channel);
  const replaced = own && own.externalId !== externalId ? own : null;
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare('DELETE FROM channel_identities WHERE (channel = ?1 AND external_id = ?2) OR (channel = ?1 AND user_id = ?3)').bind(channel, externalId, userId),
    db.prepare('INSERT INTO channel_identities (id, user_id, channel, external_id, display_name, linked_at, last_inbound_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, userId, channel, externalId, displayName, now, now),
  ]);
  return { identity: (await findIdentity(db, channel, externalId))!, previousOwner, replaced };
}

export async function unlinkIdentity(db: D1Database, userId: string, channel: Channel): Promise<boolean> {
  const r = await db.prepare('DELETE FROM channel_identities WHERE user_id = ? AND channel = ?').bind(userId, channel).run();
  return (r.meta.changes ?? 0) > 0;
}

export async function touchInbound(db: D1Database, channel: Channel, externalId: string, now = Date.now()): Promise<void> {
  await db.prepare('UPDATE channel_identities SET last_inbound_at = ? WHERE channel = ? AND external_id = ?').bind(now, channel, externalId).run();
}

export async function setNotify(db: D1Database, userId: string, channel: Channel, on: boolean): Promise<void> {
  await db.prepare('UPDATE channel_identities SET notify = ? WHERE user_id = ? AND channel = ?').bind(on ? 1 : 0, userId, channel).run();
}

/** A new one-time code for linking `channel` to this person. Earlier unused codes for the same pair stop working. Only the hash is stored. */
export async function createLinkToken(db: D1Database, userId: string, channel: Channel, now = Date.now()): Promise<string> {
  const token = randomToken();
  await db.batch([
    db.prepare('DELETE FROM link_tokens WHERE user_id = ? AND channel = ? AND used_at IS NULL').bind(userId, channel),
    db.prepare('INSERT INTO link_tokens (token_hash, user_id, channel, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').bind(await sha256(token), userId, channel, now, now + LINK_TOKEN_TTL_MS),
  ]);
  return token;
}

/** Whose code this is, without using it (so the person can be asked before the chat is linked); null when unknown, for another app, expired or used. */
export async function peekLinkToken(db: D1Database, channel: Channel, token: string, now = Date.now()): Promise<string | null> {
  const r = await db.prepare('SELECT user_id FROM link_tokens WHERE token_hash = ? AND channel = ? AND used_at IS NULL AND expires_at > ?').bind(await sha256(token), channel, now).first<{ user_id: string }>();
  return r?.user_id ?? null;
}

/** Uses a code: the person it was made for, or null when it is unknown, for another app, expired or already used. A code works once. */
export async function consumeLinkToken(db: D1Database, channel: Channel, token: string, now = Date.now()): Promise<string | null> {
  const hash = await sha256(token);
  // One statement, so two people opening the same link at the same moment cannot both win.
  const r = await db.prepare('UPDATE link_tokens SET used_at = ? WHERE token_hash = ? AND channel = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id').bind(now, hash, channel, now).first<{ user_id: string }>();
  return r?.user_id ?? null;
}

/** True the first time an update is seen, false for a repeat (the app delivers a webhook again when it was slow to answer). */
export async function claimInbound(db: D1Database, channel: Channel, updateId: string, now = Date.now()): Promise<boolean> {
  const r = await db.prepare('INSERT OR IGNORE INTO channel_inbox (channel, update_id, received_at) VALUES (?, ?, ?)').bind(channel, updateId, now).run();
  return (r.meta.changes ?? 0) > 0;
}

export async function pruneInbox(db: D1Database, now = Date.now()): Promise<number> {
  const r = await db.prepare('DELETE FROM channel_inbox WHERE received_at < ?').bind(now - INBOX_KEEP_MS).run();
  return r.meta.changes ?? 0;
}

export interface UsageDay {
  messages: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costMicros: number;
}

/**
 * Adds what the coach used for the person's day, on the model that used it: `messages` of theirs (a burst answered as one turn still counts each),
 * the tokens and the cost. One row per person, day and model.
 */
export async function recordUsage(db: D1Database, userId: string, day: string, usage: Usage, costMicros: number | null, messages = 1, model = ''): Promise<void> {
  await db
    .prepare(
      `INSERT INTO coach_usage (user_id, day, model, messages, input_tokens, cached_tokens, output_tokens, cost_micros) VALUES (?1, ?2, ?8, ?7, ?3, ?4, ?5, ?6)
       ON CONFLICT (user_id, day, model) DO UPDATE SET messages = messages + ?7, input_tokens = input_tokens + ?3, cached_tokens = cached_tokens + ?4, output_tokens = output_tokens + ?5, cost_micros = cost_micros + ?6`,
    )
    .bind(userId, day, usage.inputTokens + usage.cacheWriteTokens, usage.cachedInputTokens, usage.outputTokens, costMicros ?? 0, messages, model)
    .run();
}

/** What a person used of our allowance on one day, all our models together (what the daily limit counts). Use on their own key (`own:` rows) is not part of it. */
export async function usageOn(db: D1Database, userId: string, day: string): Promise<UsageDay> {
  const r = await db
    .prepare('SELECT COALESCE(SUM(messages), 0) AS messages, COALESCE(SUM(input_tokens), 0) AS input_tokens, COALESCE(SUM(cached_tokens), 0) AS cached_tokens, COALESCE(SUM(output_tokens), 0) AS output_tokens, COALESCE(SUM(cost_micros), 0) AS cost_micros FROM coach_usage WHERE user_id = ? AND day = ? AND model NOT LIKE \'own:%\'')
    .bind(userId, day)
    .first<{ messages: number; input_tokens: number; cached_tokens: number; output_tokens: number; cost_micros: number }>();
  return { messages: r?.messages ?? 0, inputTokens: r?.input_tokens ?? 0, cachedTokens: r?.cached_tokens ?? 0, outputTokens: r?.output_tokens ?? 0, costMicros: r?.cost_micros ?? 0 };
}

export interface CostReport {
  day: string;
  /** People the coach answered that day. */
  people: number;
  messages: number;
  costMicros: number;
  /** The most one person used that day, to see whether the limits are about right. */
  topCostMicros: number;
  /** People who used the coach on their own key that day, and how many messages: not part of the figures above, which are what it cost us. */
  own: { people: number; messages: number };
  /** What each model took: its share of the cost, and how much of what it read was cached (the part that is cheap). */
  byModel: { model: string; messages: number; costMicros: number; inputTokens: number; cachedTokens: number; outputTokens: number }[];
}

/** What the coach cost on one day, for the owner's daily log line. */
export async function costReport(db: D1Database, day: string): Promise<CostReport> {
  const total = await db
    .prepare('SELECT COUNT(DISTINCT user_id) AS people, COALESCE(SUM(messages), 0) AS messages, COALESCE(SUM(cost_micros), 0) AS cost FROM coach_usage WHERE day = ? AND model NOT LIKE \'own:%\'')
    .bind(day)
    .first<{ people: number; messages: number; cost: number }>();
  const top = await db.prepare('SELECT COALESCE(MAX(c), 0) AS top FROM (SELECT SUM(cost_micros) AS c FROM coach_usage WHERE day = ? AND model NOT LIKE \'own:%\' GROUP BY user_id)').bind(day).first<{ top: number }>();
  const { results } = await db
    .prepare('SELECT model, SUM(messages) AS messages, SUM(cost_micros) AS cost, SUM(input_tokens) AS input, SUM(cached_tokens) AS cached, SUM(output_tokens) AS output FROM coach_usage WHERE day = ? AND model NOT LIKE \'own:%\' GROUP BY model ORDER BY cost DESC, model')
    .bind(day)
    .all<{ model: string; messages: number; cost: number; input: number; cached: number; output: number }>();
  const own = await db
    .prepare("SELECT COUNT(DISTINCT user_id) AS people, COALESCE(SUM(messages), 0) AS messages FROM coach_usage WHERE day = ? AND model LIKE 'own:%'")
    .bind(day)
    .first<{ people: number; messages: number }>();
  return {
    day,
    own: { people: own?.people ?? 0, messages: own?.messages ?? 0 },
    people: total?.people ?? 0,
    messages: total?.messages ?? 0,
    costMicros: total?.cost ?? 0,
    topCostMicros: top?.top ?? 0,
    byModel: results.map((r) => ({ model: r.model || 'unknown', messages: r.messages, costMicros: r.cost, inputTokens: r.input, cachedTokens: r.cached, outputTokens: r.output })),
  };
}
