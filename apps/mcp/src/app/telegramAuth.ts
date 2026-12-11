// Telegram signs what a Mini App is opened with ("initData") using the bot token, so the server can know which Telegram account is
// using the page without any sign-in: https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
import { sameDigest } from '../auth/secrets';

export interface TelegramWebAppUser {
  /** The Telegram account id: the same as a chat's externalId. */
  id: string;
  firstName: string | null;
}

/** How old the signature may be. Telegram says to refuse stale data; a person keeps a Mini App open for a while, so a day. */
export const MAX_AUTH_AGE_S = 24 * 3600;
/** Clock differences between Telegram and us. */
const SKEW_S = 60;

const enc = new TextEncoder();
const hmac = async (key: ArrayBuffer | Uint8Array, data: string) => {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', k, enc.encode(data));
};
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** Computes the hash Telegram would send for these fields (exported so tests can sign data the way Telegram does). */
export async function signInitData(fields: Record<string, string>, botToken: string): Promise<string> {
  const check = Object.entries(fields)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = await hmac(enc.encode('WebAppData'), botToken);
  return hex(await hmac(secret, check));
}

/** The Telegram account behind a Mini App's initData, or null when it was not signed by our bot, is too old, or is not a person. */
export async function verifyInitData(initData: string, botToken: string, nowMs = Date.now()): Promise<TelegramWebAppUser | null> {
  if (!initData || initData.length > 4096 || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  const fields: Record<string, string> = {};
  for (const [k, v] of params) if (k !== 'hash') fields[k] = v;
  if (!sameDigest(await signInitData(fields, botToken), hash)) return null;
  const authDate = Number(fields.auth_date);
  const age = nowMs / 1000 - authDate;
  if (!Number.isFinite(authDate) || age > MAX_AUTH_AGE_S || age < -SKEW_S) return null;
  try {
    const user = JSON.parse(fields.user ?? '') as { id?: unknown; is_bot?: unknown; first_name?: unknown };
    if (typeof user.id !== 'number' || !Number.isSafeInteger(user.id) || user.is_bot === true) return null;
    return { id: String(user.id), firstName: typeof user.first_name === 'string' ? user.first_name : null };
  } catch {
    return null;
  }
}
