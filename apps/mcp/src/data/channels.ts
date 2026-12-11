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

/** Adds what the coach used for the person's day: `messages` of theirs (a burst answered as one turn still counts each), the tokens and the cost. */
export async function recordUsage(db: D1Database, userId: string, day: string, usage: Usage, costMicros: number | null, messages = 1): Promise<void> {
  await db
    .prepare(
      `INSERT INTO coach_usage (user_id, day, messages, input_tokens, cached_tokens, output_tokens, cost_micros) VALUES (?1, ?2, ?7, ?3, ?4, ?5, ?6)
       ON CONFLICT (user_id, day) DO UPDATE SET messages = messages + ?7, input_tokens = input_tokens + ?3, cached_tokens = cached_tokens + ?4, output_tokens = output_tokens + ?5, cost_micros = cost_micros + ?6`,
    )
    .bind(userId, day, usage.inputTokens + usage.cacheWriteTokens, usage.cachedInputTokens, usage.outputTokens, costMicros ?? 0, messages)
    .run();
}

export async function usageOn(db: D1Database, userId: string, day: string): Promise<UsageDay> {
  const r = await db.prepare('SELECT * FROM coach_usage WHERE user_id = ? AND day = ?').bind(userId, day).first<{ messages: number; input_tokens: number; cached_tokens: number; output_tokens: number; cost_micros: number }>();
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
}

/** What the coach cost on one day, for the owner's daily log line (the days in coach_usage are each person's own local days). */
export async function costReport(db: D1Database, day: string): Promise<CostReport> {
  const r = await db.prepare('SELECT COUNT(*) AS people, COALESCE(SUM(messages), 0) AS messages, COALESCE(SUM(cost_micros), 0) AS cost, COALESCE(MAX(cost_micros), 0) AS top FROM coach_usage WHERE day = ?').bind(day).first<{ people: number; messages: number; cost: number; top: number }>();
  return { day, people: r?.people ?? 0, messages: r?.messages ?? 0, costMicros: r?.cost ?? 0, topCostMicros: r?.top ?? 0 };
}
