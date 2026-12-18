// Linking a chat account to a person from inside the chat (T4), for someone who starts in the app instead of in Claude:
//   /start            -> "Which email do you use for Fitwell?"
//   ana@example.com   -> a 6-digit code is emailed (only when it is a Fitwell account that has signed in before)
//   123456            -> linked
// The answer to the email step is the same whether or not the address is a Fitwell account, so the chat cannot be used to find out who is.
// Someone who was invited but has never signed in (a friend who does not use Claude) accepts the terms and the privacy notice in the chat, after
// the code and before anything is connected: that is the consent a first sign-in in Claude would have asked for.
// The same limits as the web sign-in: five tries per code, ten minutes, and a few codes per address and chat per hour.
import { linkCodeMail, type Mailer } from '../auth/mailer';
import { randomCode, sameDigest, sha256 } from '../auth/secrets';
import { findUserByEmail, findUser, normalizeEmail, recordLogin, type User } from '../data/users';
import type { Channel } from '../data/channels';

export const EMAIL_STEP_TTL_MS = 15 * 60_000;
export const CODE_TTL_MS = 10 * 60_000;
export const MAX_ATTEMPTS = 5;
export const PER_EMAIL_PER_HOUR = 3;
export const PER_CHAT_PER_HOUR = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APP_NAME: Record<Channel, string> = { telegram: 'Telegram', whatsapp: 'WhatsApp', imessage: 'iMessage' };

export const ASK_EMAIL = 'Which email address do you use for Fitwell? Send it here, or /cancel.';
export const BAD_EMAIL = 'That does not look like an email address. Send the one you use for Fitwell, or /cancel.';
export const SENT_CODE = 'If that address is a Fitwell account that has signed in before, I have emailed it a 6-digit code. Send the code here. It works for 10 minutes.';
export const TOO_MANY = 'That is too many codes for now. Try again in an hour.';
export const EXPIRED = 'That took too long. Send /start to begin again.';
export const CANCELLED = 'Cancelled.';
export const LINKED = 'You are connected to Fitwell.';
export const consentAsk = (publicUrl: string, ai: boolean, keys = false) =>
  `One more thing before I connect you. Please read the terms of service (${publicUrl}/terms) and the privacy notice (${publicUrl}/privacy). In short: ${
    ai ? 'I am an AI, I can be wrong, and what you write here, with the Fitwell data I need to answer, is sent to an AI model outside the EU.' : 'I send you reminders and summaries and show you your own Fitwell data here. There is no AI in this chat, and nothing you write here goes to one'+(keys ? ' unless you add your own API key later (/key): then your messages go to Anthropic, on your own account.' : '.')
  } Reply AGREE to accept, or /cancel.`;
export const CONSENT_AGAIN = 'To connect, reply AGREE to accept the terms and the privacy notice, or /cancel.';
export const wrongCode = (left: number) => (left > 0 ? `That code is not right. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong codes. Send /start to begin again.');

/** "andrey@example.com" as "a*****@example.com": enough for the person to know it is theirs, not enough to hand the address to someone else. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return '***';
  return `${email[0]}${'*'.repeat(Math.min(Math.max(at - 1, 3), 8))}${email.slice(at)}`;
}

export interface LinkingDeps {
  db: D1Database;
  mailer: Mailer;
  /** The server's public address: where the terms and the privacy notice are. */
  publicUrl: string;
  /** Whether there is an AI in the chat: what the consent text says goes where. */
  ai: boolean;
  /** The server can store a person's own API key (/key): the consent says what that would mean. */
  keys?: boolean;
  now?: () => number;
  log?: (event: string, detail: Record<string, unknown>) => void;
}

interface Attempt {
  display_name: string | null;
  step: 'email' | 'code' | 'consent';
  email: string | null;
  user_id: string | null;
  code_hash: string | null;
  attempts: number;
  expires_at: number;
}

export async function beginLinking(db: D1Database, channel: Channel, externalId: string, displayName: string | null, now = Date.now()): Promise<void> {
  await db
    .prepare("INSERT OR REPLACE INTO link_attempts (channel, external_id, display_name, step, created_at, expires_at) VALUES (?, ?, ?, 'email', ?, ?)")
    .bind(channel, externalId, displayName, now, now + EMAIL_STEP_TTL_MS)
    .run();
}

export async function cancelLinking(db: D1Database, channel: Channel, externalId: string): Promise<boolean> {
  const r = await db.prepare('DELETE FROM link_attempts WHERE channel = ? AND external_id = ?').bind(channel, externalId).run();
  return (r.meta.changes ?? 0) > 0;
}

export type LinkingResult = { text: string; linked?: { userId: string; displayName: string | null } };

/** What a message from a chat account that is not linked means for an attempt in progress; null when there is none (the message is just a stranger's). */
export async function handleLinkingText(deps: LinkingDeps, channel: Channel, externalId: string, text: string): Promise<LinkingResult | null> {
  const now = deps.now?.() ?? Date.now();
  // Old attempts and sends are removed as a side effect, so nothing needs its own cleanup job.
  await deps.db.batch([deps.db.prepare('DELETE FROM link_attempts WHERE expires_at < ?').bind(now), deps.db.prepare('DELETE FROM link_sends WHERE sent_at < ?').bind(now - 3_600_000)]);
  const a = await deps.db.prepare('SELECT * FROM link_attempts WHERE channel = ? AND external_id = ?').bind(channel, externalId).first<Attempt>();
  if (!a) return null;
  if (a.step === 'email') return askedEmail(deps, channel, externalId, a, text.trim(), now);
  return a.step === 'code' ? askedCode(deps, channel, externalId, a, text.trim(), now) : askedConsent(deps, channel, externalId, a, text.trim(), now);
}

async function askedEmail(deps: LinkingDeps, channel: Channel, externalId: string, a: Attempt, text: string, now: number): Promise<LinkingResult> {
  const email = normalizeEmail(text);
  if (!EMAIL_RE.test(email)) return { text: BAD_EMAIL };
  // Counted after recording this one, so parallel messages cannot slip past the limit.
  const hourAgo = now - 3_600_000;
  const keys = [`email:${email}`, `chat:${channel}:${externalId}`];
  await deps.db.batch(keys.map((k) => deps.db.prepare('INSERT INTO link_sends (key, sent_at) VALUES (?, ?)').bind(k, now)));
  const count = async (k: string) => (await deps.db.prepare('SELECT COUNT(*) AS n FROM link_sends WHERE key = ? AND sent_at > ?').bind(k, hourAgo).first<number>('n'))!;
  if ((await count(keys[0]!)) > PER_EMAIL_PER_HOUR || (await count(keys[1]!)) > PER_CHAT_PER_HOUR) return { text: TOO_MANY };

  // Only someone who already has an account (made when they first signed in from Claude or ChatGPT) is sent a code; anyone else gets the same
  // answer and no email.
  const eligible = await findUserByEmail(deps.db, email);
  const code = randomCode();
  await deps.db
    .prepare("UPDATE link_attempts SET step = 'code', email = ?, user_id = ?, code_hash = ?, attempts = 0, expires_at = ? WHERE channel = ? AND external_id = ?")
    .bind(email, eligible?.id ?? null, await sha256(`${channel}:${externalId}:${code}`), now + CODE_TTL_MS, channel, externalId)
    .run();
  if (eligible) {
    try {
      await deps.mailer.send(linkCodeMail(email, code, APP_NAME[channel]));
    } catch (e) {
      deps.log?.('link_mail_failed', { error: e instanceof Error ? e.message : 'unknown' });
    }
  }
  return { text: SENT_CODE };
}

async function askedCode(deps: LinkingDeps, channel: Channel, externalId: string, a: Attempt, text: string, now: number): Promise<LinkingResult> {
  // The try is counted before the code is compared, in one statement, so parallel guesses cannot get past the limit.
  const counted = await deps.db
    .prepare('UPDATE link_attempts SET attempts = attempts + 1 WHERE channel = ? AND external_id = ? AND attempts < ? AND expires_at > ? RETURNING attempts')
    .bind(channel, externalId, MAX_ATTEMPTS, now)
    .first<{ attempts: number }>();
  if (!counted) {
    await cancelLinking(deps.db, channel, externalId);
    return { text: EXPIRED };
  }
  const code = text.replace(/\s/g, '');
  const ok = a.user_id !== null && a.code_hash !== null && /^\d{6}$/.test(code) && sameDigest(await sha256(`${channel}:${externalId}:${code}`), a.code_hash);
  if (!ok) {
    const left = MAX_ATTEMPTS - counted.attempts;
    if (left <= 0) await cancelLinking(deps.db, channel, externalId);
    return { text: wrongCode(left) };
  }
  const user = await findUser(deps.db, a.user_id!);
  if (!user) return { text: EXPIRED };
  // Someone who has not accepted the terms yet (never signed in through Claude) does so here, before anything is connected.
  if (!isConsented(user)) {
    const moved = await deps.db.prepare("UPDATE link_attempts SET step = 'consent', code_hash = NULL, attempts = 0, expires_at = ? WHERE channel = ? AND external_id = ? AND step = 'code'").bind(now + CODE_TTL_MS, channel, externalId).run();
    return (moved.meta.changes ?? 0) === 0 ? { text: EXPIRED } : { text: consentAsk(deps.publicUrl, deps.ai, deps.keys) };
  }
  return finish(deps, channel, externalId, a);
}

const isConsented = (u: Pick<User, 'status' | 'consented_at'>) => u.status === 'active' && u.consented_at !== null;

/** Used once: the attempt is deleted before anything else, so the same code or answer cannot link twice at the same moment. */
async function finish(deps: LinkingDeps, channel: Channel, externalId: string, a: Attempt): Promise<LinkingResult> {
  const claimed = await deps.db.prepare('DELETE FROM link_attempts WHERE channel = ? AND external_id = ?').bind(channel, externalId).run();
  if ((claimed.meta.changes ?? 0) === 0) return { text: EXPIRED };
  return { text: LINKED, linked: { userId: a.user_id!, displayName: a.display_name } };
}

async function askedConsent(deps: LinkingDeps, channel: Channel, externalId: string, a: Attempt, text: string, now: number): Promise<LinkingResult> {
  if (a.expires_at <= now || !a.user_id) {
    await cancelLinking(deps.db, channel, externalId);
    return { text: EXPIRED };
  }
  if (!/^agree\.?$/i.test(text)) return { text: CONSENT_AGAIN };
  const claimed = await deps.db.prepare('DELETE FROM link_attempts WHERE channel = ? AND external_id = ?').bind(channel, externalId).run();
  if ((claimed.meta.changes ?? 0) === 0) return { text: EXPIRED };
  // The same record a first sign-in leaves: active, with the time consent was given.
  await recordLogin(deps.db, a.user_id, now);
  return { text: LINKED, linked: { userId: a.user_id, displayName: a.display_name } };
}
