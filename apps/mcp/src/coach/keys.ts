// A person's own API key (T9a): encrypted at rest, shown only as its last four characters, decrypted only inside the turn that uses it, and added only
// through the page a one-time link opens (never in a chat message). It is never logged, never in the history and never in an error message.
import { randomToken, sha256 } from '../auth/secrets';

export type KeyProvider = 'anthropic';
export const KEY_TOKEN_TTL_MS = 15 * 60_000;
/** Tries at saving a key with one link: each makes a call to the provider, so a link cannot be used to test a list of keys. */
export const MAX_KEY_ATTEMPTS = 5;

/** What may be shown about a key: never the key. */
export interface KeyInfo {
  provider: KeyProvider;
  last4: string;
  model: string;
  lastError: string | null;
}

/** What a turn runs on when the person has a working key of their own. */
export interface ActiveKey extends KeyInfo {
  apiKey: string;
}

interface Row {
  provider: KeyProvider;
  ciphertext: string;
  iv: string;
  last4: string;
  model: string;
  last_error: string | null;
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** KEY_ENCRYPTION_KEY is 32 random bytes, base64 (`openssl rand -base64 32`). */
async function aesKey(secret: string): Promise<CryptoKey> {
  const raw = unb64(secret);
  if (raw.length !== 32) throw new Error('KEY_ENCRYPTION_KEY must be 32 bytes, base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** The person's id is the additional data: a stored key copied to another person's row does not decrypt. */
async function encrypt(secret: string, userId: string, plaintext: string): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(userId) }, await aesKey(secret), new TextEncoder().encode(plaintext));
  return { ciphertext: b64(new Uint8Array(data)), iv: b64(iv) };
}

async function decrypt(secret: string, userId: string, row: Pick<Row, 'ciphertext' | 'iv'>): Promise<string> {
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(row.iv), additionalData: new TextEncoder().encode(userId) }, await aesKey(secret), unb64(row.ciphertext));
  return new TextDecoder().decode(data);
}

/** Saves (or replaces) the person's key. Saving it again clears an earlier error: it is how a revoked or empty key is put right. */
export async function saveKey(db: D1Database, secret: string, userId: string, key: { provider: KeyProvider; apiKey: string; model: string }, now = Date.now()): Promise<KeyInfo> {
  const { ciphertext, iv } = await encrypt(secret, userId, key.apiKey);
  const last4 = key.apiKey.slice(-4);
  await db
    .prepare(
      `INSERT INTO coach_keys (user_id, provider, ciphertext, iv, last4, model, created_at, last_ok_at, last_error) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, NULL)
       ON CONFLICT (user_id) DO UPDATE SET provider = ?2, ciphertext = ?3, iv = ?4, last4 = ?5, model = ?6, created_at = ?7, last_ok_at = ?7, last_error = NULL`,
    )
    .bind(userId, key.provider, ciphertext, iv, last4, key.model, now)
    .run();
  return { provider: key.provider, last4, model: key.model, lastError: null };
}

/** What can be said about the person's key (null when there is none). The secret is not needed and the key is not read. */
export async function keyInfo(db: D1Database, userId: string): Promise<KeyInfo | null> {
  const r = await db.prepare('SELECT provider, last4, model, last_error FROM coach_keys WHERE user_id = ?').bind(userId).first<Pick<Row, 'provider' | 'last4' | 'model' | 'last_error'>>();
  return r ? { provider: r.provider, last4: r.last4, model: r.model, lastError: r.last_error } : null;
}

/** The key the person's turns run on: null when there is none, when it stopped working (until it is saved again), or when the server cannot decrypt it. */
export async function activeKey(db: D1Database, secret: string | undefined, userId: string): Promise<ActiveKey | null> {
  if (!secret) return null;
  const r = await db.prepare('SELECT provider, ciphertext, iv, last4, model, last_error FROM coach_keys WHERE user_id = ?').bind(userId).first<Row>();
  if (!r || r.last_error) return null;
  try {
    return { provider: r.provider, apiKey: await decrypt(secret, userId, r), last4: r.last4, model: r.model, lastError: null };
  } catch {
    return null;
  }
}

/** Whether the person has a key that is in use (a cheap check that decrypts nothing). */
export async function hasWorkingKey(db: D1Database, secret: string | undefined, userId: string): Promise<boolean> {
  if (!secret) return false;
  const r = await db.prepare('SELECT 1 AS one FROM coach_keys WHERE user_id = ? AND last_error IS NULL').bind(userId).first();
  return r !== null;
}

export async function removeKey(db: D1Database, userId: string): Promise<boolean> {
  const r = await db.prepare('DELETE FROM coach_keys WHERE user_id = ?').bind(userId).run();
  return (r.meta.changes ?? 0) > 0;
}

/** The provider refused the key: it is not used again until it is saved again. `error` is a short reason, never anything from the request. */
export async function markKeyError(db: D1Database, userId: string, error: string): Promise<void> {
  await db.prepare('UPDATE coach_keys SET last_error = ? WHERE user_id = ?').bind(error, userId).run();
}

export async function markKeyOk(db: D1Database, userId: string, now = Date.now()): Promise<void> {
  await db.prepare('UPDATE coach_keys SET last_ok_at = ? WHERE user_id = ?').bind(now, userId).run();
}

/** A new link for adding a key. Earlier unused links stop working. Only the hash is stored. */
export async function createKeyToken(db: D1Database, userId: string, now = Date.now()): Promise<string> {
  const token = randomToken();
  await db.batch([
    db.prepare('DELETE FROM key_tokens WHERE user_id = ? AND used_at IS NULL').bind(userId),
    db.prepare('INSERT INTO key_tokens (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now, now + KEY_TOKEN_TTL_MS),
  ]);
  return token;
}

/** Whose link this is, without using it (to show the page); null when unknown, expired, used or out of tries. */
export async function peekKeyToken(db: D1Database, token: string, now = Date.now()): Promise<string | null> {
  const r = await db.prepare('SELECT user_id FROM key_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND attempts < ?').bind(await sha256(token), now, MAX_KEY_ATTEMPTS).first<{ user_id: string }>();
  return r?.user_id ?? null;
}

/** Counts one try at saving a key and returns whose link it is, or null when the link is no longer good. One statement, so tries cannot be raced. */
export async function tryKeyToken(db: D1Database, token: string, now = Date.now()): Promise<string | null> {
  const r = await db
    .prepare('UPDATE key_tokens SET attempts = attempts + 1 WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND attempts < ? RETURNING user_id')
    .bind(await sha256(token), now, MAX_KEY_ATTEMPTS)
    .first<{ user_id: string }>();
  return r?.user_id ?? null;
}

/** The key was saved: the link is used up. */
export async function finishKeyToken(db: D1Database, token: string, now = Date.now()): Promise<void> {
  await db.prepare('UPDATE key_tokens SET used_at = ? WHERE token_hash = ?').bind(now, await sha256(token)).run();
}

/** The address of the page a key is added on. */
export const keyLink = (publicUrl: string, token: string) => `${publicUrl}/settings/key?t=${token}`;
