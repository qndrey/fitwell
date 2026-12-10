// POST /channels/telegram: Telegram delivers every message and button tap here. Answered with 200 at once; the work is handed to the person's
// conversation (a Durable Object), so a slow model never makes Telegram deliver the same update again.
import { sameDigest, sha256 } from '../../auth/secrets';
import type { Inbound } from '../../coach/conversation';
import { claimInbound, findIdentity, touchInbound } from '../../data/channels';
import type { TelegramApi } from './api';
import { CONFIRM_NO, CONFIRM_YES } from './render';

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
}
interface TgMessage {
  message_id: number;
  from?: TgUser;
  chat: { id: number; type: string };
  text?: string;
}
interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: { id: number; type: string } } };
}

export interface TelegramDeps {
  db: D1Database;
  /** TELEGRAM_WEBHOOK_SECRET: the value given to setWebhook, which Telegram sends back in a header with every update. */
  secret: string;
  api: TelegramApi;
  enqueue(userId: string, item: Inbound): Promise<void>;
  waitUntil(p: Promise<unknown>): void;
  now?: () => number;
}

export const HELP = 'I am the Fitwell coach. Tell me what you ate or how you trained, ask what to eat or lift today, or ask how your week is going. Send /today for today\'s plan.';
export const NOT_A_MEMBER = 'Hi, I am the Fitwell coach. I only talk to people with a Fitwell account. If you have one, link this chat from Claude. If not, you can ask for an invitation at https://fitwell.fyi.';
export const TEXT_ONLY = 'I can only read text for now. Photos and voice notes are coming soon.';
export const TODAY = 'What is on my plan for today?';
const HOUR = 3_600_000;

export async function handleTelegram(request: Request, deps: TelegramDeps): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  // Both sides hashed first: the comparison takes the same time whatever the header holds.
  const sent = await sha256(request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '');
  if (!sameDigest(sent, await sha256(deps.secret))) return new Response('Unauthorized', { status: 401 });

  let update: TgUpdate;
  try {
    update = (await request.json()) as TgUpdate;
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (typeof update.update_id !== 'number') return new Response('Bad request', { status: 400 });
  const now = deps.now?.() ?? Date.now();
  // A repeated delivery is already being handled.
  if (!(await claimInbound(deps.db, 'telegram', String(update.update_id), now))) return new Response('ok');

  const reply = (chatId: number | string, text: string) => deps.waitUntil(deps.api.sendMessage(String(chatId), text, undefined, false).catch(() => {}));

  if (update.callback_query) {
    const q = update.callback_query;
    const identity = await findIdentity(deps.db, 'telegram', String(q.from.id));
    deps.waitUntil(deps.api.answerCallback(q.id).catch(() => {}));
    const m = /^c:([yn]):(.+)$/.exec(q.data ?? '');
    if (!identity || !m || !q.message) return new Response('ok');
    // The buttons are used up whatever the answer turns out to be (the conversation says when it was an old question).
    deps.waitUntil(deps.api.clearButtons(String(q.message.chat.id), q.message.message_id).catch(() => {}));
    await touchInbound(deps.db, 'telegram', identity.externalId, now);
    await deps.enqueue(identity.userId, { kind: 'answer', channel: 'telegram', externalId: identity.externalId, yes: m[1] === 'y', id: m[2]!, receivedAt: now });
    return new Response('ok');
  }

  const msg = update.message;
  // Only private chats with a person: the coach is not in groups, and other bots are not people.
  if (!msg || !msg.from || msg.from.is_bot || msg.chat.type !== 'private') return new Response('ok');
  const identity = await findIdentity(deps.db, 'telegram', String(msg.from.id));
  if (!identity) {
    // A stranger gets a fixed text, no model call, and at most once an hour (nobody can run up the bill or make the bot talk back for ever).
    if (await claimInbound(deps.db, 'telegram', `unknown:${msg.from.id}:${Math.floor(now / HOUR)}`, now)) reply(msg.chat.id, NOT_A_MEMBER);
    return new Response('ok');
  }
  await touchInbound(deps.db, 'telegram', identity.externalId, now);

  const text = msg.text?.trim();
  if (!text) {
    reply(msg.chat.id, TEXT_ONLY);
    return new Response('ok');
  }
  const command = /^\/([a-z_]+)(?:@\w+)?(?:\s|$)/i.exec(text)?.[1]?.toLowerCase();
  if (command === 'start' || command === 'help') {
    reply(msg.chat.id, HELP);
    return new Response('ok');
  }
  const content = command === 'today' ? TODAY : text;
  await deps.enqueue(identity.userId, { kind: 'message', channel: 'telegram', externalId: identity.externalId, blocks: [{ type: 'text', text: content }], receivedAt: now });
  return new Response('ok');
}

export { CONFIRM_NO, CONFIRM_YES };
