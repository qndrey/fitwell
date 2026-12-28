// POST /channels/telegram: Telegram delivers every message and button tap here. Answered with 200 at once; the work is handed to the person's
// conversation (a Durable Object), so a slow model never makes Telegram deliver the same update again.
//
// Who may do what:
//   anyone          /start <code> (a link made in Claude), /start (link by email code), the answers to that, /cancel
//   a linked person everything else: the coach, /today, /help, /stop, /resume, /unlink
// A stranger never reaches the model.
import type { Mailer } from '../../auth/mailer';
import { sameDigest, sha256 } from '../../auth/secrets';
import type { KeyInfo } from '../../coach/keys';
import { keyIn } from '../../coach/providers/keyPatterns';
import type { Inbound } from '../../coach/conversation';
import { claimInbound, consumeLinkToken, findIdentity, identitiesOf, linkIdentity, peekLinkToken, setNotify, touchInbound, unlinkIdentity } from '../../data/channels';
import type { MediaRef } from '../types';
import { findUser } from '../../data/users';
import { ASK_EMAIL, beginLinking, cancelLinking, CANCELLED, handleLinkingText, maskEmail } from '../linking';
import type { TelegramApi } from './api';
import { parsePlain, type PlainCommand, type PlainReply } from '../plain';
import { renderReply } from './render';
import { MAX_PHOTO_BYTES, MAX_VOICE_SECONDS, PHOTO_TOO_BIG, VOICE_TOO_LONG } from './media';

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
  caption?: string;
  /** The same picture in several sizes, smallest first; Telegram makes the largest at most 1280 px. */
  photo?: { file_id: string; file_size?: number }[];
  voice?: { file_id: string; duration: number; file_size?: number };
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
  mailer: Mailer;
  /** Whether there is an AI behind the chat (COACH_AI). Off: free text, photos and voice get a fixed reply, and nothing is handed to a model. */
  ai: boolean;
  /** Answers the messages that are plain commands, by code (T10, src/channels/plain.ts): free, and no model. Without it they go to the coach. */
  plain?(userId: string, command: PlainCommand): Promise<PlainReply>;
  /**
   * A person's own API key (T9a), when the server can store one. `link` makes the one-time address of the page where it is added (the key itself never goes
   * through the chat); `has` is whether they have a working one (then the coach is there for them even when COACH_AI is off).
   */
  keys?: {
    link(userId: string): Promise<string>;
    info(userId: string): Promise<KeyInfo | null>;
    remove(userId: string): Promise<boolean>;
    has(userId: string): Promise<boolean>;
  };
  /** The server's public address, for the privacy notice link (/privacy). */
  publicUrl: string;
  enqueue(userId: string, item: Inbound): Promise<void>;
  /** Erases a person's conversation (history and anything waiting): when they have no chat app linked any more. */
  forget(userId: string): Promise<void>;
  waitUntil(p: Promise<unknown>): void;
  now?: () => number;
}

export const HELP = "I am the Fitwell coach, an AI. Tell me what you ate or how you trained, ask what to eat or lift today, or ask how your week is going. /today for today so far, /week and /streak for how you are doing, /dashboard for the charts, /plan for the week ahead, /shopping for your list, /workout to start a workout here, /water 250 to add water, /stop to pause reminders, /unlink to disconnect this chat, /privacy for how your data is used.";
export const privacyText = (publicUrl: string) => `Fitwell's privacy notice, with what is sent where when you talk to the coach: ${publicUrl}/privacy`;
/** What anyone who is not connected gets for whatever they send: the same short text every time, so a command never meets silence. No model is involved. */
export const NOT_CONNECTED = "You are not connected to Fitwell yet. Send /start to connect this chat to your Fitwell account. No account yet? Add Fitwell in Claude or ChatGPT and sign in once (https://fitwell.fyi), then send /start here.";
export const HELP_NO_AI =
  'I send your reminders and summaries, and I can show you your data. /today for today so far, /week and /streak for how you are doing, /dashboard and /mealplan for the charts and your plan, /plan for the week and /shopping for your list, /workout to start one of your saved workouts here, /water 250 to add water, and "same as yesterday" to repeat a meal. To log or plan anything else, use Fitwell in Claude or ChatGPT. /stop pauses reminders, /unlink disconnects this chat, /privacy shows how your data is used.';
export const NO_AI_REPLY = 'I cannot chat or read photos and voice notes. ' + HELP_NO_AI;
export const CONNECTED_NO_AI = 'You are connected. ' + HELP_NO_AI;
const helpFor = (ai: boolean) => (ai ? HELP : HELP_NO_AI);
export const NO_AI_REPLY_KEYS = NO_AI_REPLY + ' To chat with the coach here, you can use your own Anthropic API key: send /key.';
export const KEYS_OFF = 'Own API keys are not set up on this server.';
/** What the person is told when a key was pasted into the chat: the message is deleted, and the key must be treated as leaked. */
export const keyPasted = (provider: string, link?: string) =>
  `That looks like a ${provider} API key. I deleted your message, but treat the key as leaked: revoke it in your ${provider} console now. ${provider === 'Anthropic' && link ? `To use your own key safely, create a new one and add it on this page (it is not read in the chat): ${link}` : 'Keys are never added in the chat.'}`;
export const keyStatus = (info: KeyInfo | null, link: string) =>
  !info
    ? `You can use your own Anthropic API key: the coach then runs on your account, with no daily limit, and Anthropic bills you. Add one on this page, not in the chat: ${link}`
    : info.lastError
      ? `Your Anthropic key (…${info.last4}) stopped working (${info.lastError === 'no_credit' ? 'no credit left' : 'not accepted any more'}). Save a working one here: ${link}`
      : `Your own Anthropic key (…${info.last4}) is on, with no daily limit. To replace it, use this page: ${link}. /key remove takes it off.`;
export const KEY_REMOVED = 'Your key is removed from Fitwell. (To make sure nobody else can use it, revoke it in the Anthropic Console too.)';
export const NO_KEY = 'You have no key saved.';
export const TEXT_ONLY = 'I can read text, photos and voice notes. That kind of message I cannot read yet.';
export const JUST_CONNECTED = 'I just connected this chat to my Fitwell account. Say hello in a line. If my account is new, start the setup.';
export const BAD_LINK = 'That link has expired or was already used. Ask your agent for a new one, or send /start here to connect with a code.';
export const STOPPED = 'Okay, no more reminders from me here. You can still write to me any time. /resume turns them back on.';
export const RESUMED = 'Reminders are back on.';
export const ASK_UNLINK = 'Disconnect this chat from your Fitwell account? I will forget our conversation here.';
export const UNLINKED = 'Disconnected. Send /start any time to connect again.';
export const LINK_DECLINED = 'Okay, not connected. If you did not ask for this, you can ignore the link.';
export const confirmLink = (masked: string, movesFrom?: string) =>
  `Connect this chat to the Fitwell account ${masked}? Say Yes only if that is your own account: whoever owns it will see what you write here.${movesFrom ? ` This chat is connected to ${movesFrom} now, and Yes moves it.` : ''}`;
export const KEPT = 'Okay, still connected.';
export const MOVED = 'This chat is no longer connected to your Fitwell account: you connected another Telegram account. Send /start if that was not you.';

/** A send that failed in the background (the answer to Telegram has gone already): said in the log, which is the only place anyone can see it. Telegram's own words, never anything of ours. */
const failed = (what: string) => (e: unknown) => console.error('telegram', what, 'failed:', e instanceof Error ? e.message : 'unknown');

const command = (text: string | undefined) => {
  const m = /^\/([a-z_]+)(?:@\w+)?(?:\s+(\S+))?/i.exec(text ?? '');
  return m ? { name: m[1]!.toLowerCase(), arg: m[2] } : undefined;
};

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
  const ctx = new Ctx(deps, now);

  if (update.callback_query) await ctx.callback(update.callback_query);
  else if (update.message) await ctx.message(update.message);
  return new Response('ok');
}

class Ctx {
  constructor(
    private readonly deps: TelegramDeps,
    private readonly now: number,
  ) {}

  /** A plain message in the background (the answer to Telegram goes first). */
  private say(chatId: number | string, text: string, markup?: Parameters<TelegramApi['sendMessage']>[2]) {
    this.deps.waitUntil(this.deps.api.sendMessage(String(chatId), text, markup, false).catch(failed('sendMessage')));
  }

  async callback(q: NonNullable<TgUpdate['callback_query']>): Promise<void> {
    const { db, api } = this.deps;
    this.deps.waitUntil(api.answerCallback(q.id).catch(failed('answerCallback')));
    if (q.message?.chat.type === 'private') {
      const l = /^l:(?:(y):(.+)|n)$/.exec(q.data ?? '');
      if (l) {
        this.deps.waitUntil(api.clearButtons(String(q.message.chat.id), q.message.message_id).catch(failed('clearButtons')));
        if (!l[1]) return this.say(q.message.chat.id, LINK_DECLINED);
        return this.linkWithCode(q.message.chat.id, String(q.from.id), q.from.first_name ?? null, l[2]!, true);
      }
    }
    const identity = await findIdentity(db, 'telegram', String(q.from.id));
    if (!identity || !q.message) return;
    const chatId = q.message.chat.id;
    // Used up whatever the answer turns out to be (the conversation says when it was an old question).
    const clear = () => this.deps.waitUntil(api.clearButtons(String(chatId), q.message!.message_id).catch(failed('clearButtons')));

    const u = /^u:([yn])$/.exec(q.data ?? '');
    if (u) {
      clear();
      if (u[1] === 'n') return this.say(chatId, KEPT);
      await unlinkIdentity(db, identity.userId, 'telegram');
      if ((await identitiesOf(db, identity.userId)).length === 0) await this.deps.forget(identity.userId);
      return this.say(chatId, UNLINKED);
    }
    const c = /^c:([yn]):(.+)$/.exec(q.data ?? '');
    if (!c) return;
    clear();
    if (!(await this.aiFor(identity.userId))) return; // no coach, so no question is waiting for a yes
    await touchInbound(db, 'telegram', identity.externalId, this.now);
    await this.deps.enqueue(identity.userId, { kind: 'answer', channel: 'telegram', externalId: identity.externalId, yes: c[1] === 'y', id: c[2]!, receivedAt: this.now });
  }

  async message(msg: TgMessage): Promise<void> {
    const { db } = this.deps;
    // Only private chats with a person: the coach is not in groups, and other bots are not people.
    if (!msg.from || msg.from.is_bot || msg.chat.type !== 'private') return;
    const externalId = String(msg.from.id);
    const name = msg.from.first_name ?? null;
    const text = msg.text?.trim();
    const cmd = command(text);

    // An API key pasted into the chat: deleted, never read by anyone, and the person is told to revoke it. Before anything else, for everyone (a key
    // sent to a bot that does not know the person is just as leaked). The model, the history and the logs never see it.
    const pasted = keyIn(msg.text) ?? keyIn(msg.caption);
    if (pasted) return this.pasted(msg, externalId, pasted);

    // The privacy notice is for everyone, linked or not: it is what someone reads before deciding to connect.
    if (cmd?.name === 'privacy') return this.say(msg.chat.id, privacyText(this.deps.publicUrl));

    // A link made in Claude (t.me/<bot>?start=<code>): works for a stranger and for someone moving to this account.
    if (cmd?.name === 'start' && cmd.arg) return this.linkWithCode(msg.chat.id, externalId, name, cmd.arg, false);

    const identity = await findIdentity(db, 'telegram', externalId);
    if (!identity) return this.stranger(msg.chat.id, externalId, name, text, cmd?.name);

    await touchInbound(db, 'telegram', externalId, this.now);
    // The coach is there when the server has one (COACH_AI) or the person brought their own key.
    const ai = await this.aiFor(identity.userId);
    // A photo or voice note goes to the coach as a reference: the file is fetched (and a voice note transcribed) when its turn runs.
    // Without an AI there is nothing to read a photo, a voice note or a sentence: they are told what the bot does instead.
    if (!ai && !text) return this.say(msg.chat.id, this.noAi());
    const media = this.media(msg);
    if (media === 'too_big') return this.say(msg.chat.id, PHOTO_TOO_BIG);
    if (media === 'too_long') return this.say(msg.chat.id, VOICE_TOO_LONG);
    if (media) {
      const caption = msg.caption?.trim();
      return this.deps.enqueue(identity.userId, { kind: 'message', channel: 'telegram', externalId, blocks: [...(caption ? [{ type: 'text' as const, text: caption }] : []), media], receivedAt: this.now });
    }
    if (!text) return this.say(msg.chat.id, TEXT_ONLY);
    switch (cmd?.name) {
      case 'start':
      case 'help':
        return this.say(msg.chat.id, helpFor(ai));
      case 'stop':
        await db.prepare("UPDATE channel_identities SET notify = 0 WHERE channel = 'telegram' AND external_id = ?").bind(externalId).run();
        return this.say(msg.chat.id, STOPPED);
      case 'resume':
        await setNotify(db, identity.userId, 'telegram', true);
        return this.say(msg.chat.id, RESUMED);
      case 'key':
        return this.key(identity.userId, msg.chat.id, cmd.arg);
      case 'unlink':
        return this.say(msg.chat.id, ASK_UNLINK, { inline_keyboard: [[{ text: 'Disconnect', callback_data: 'u:y' }, { text: 'Keep', callback_data: 'u:n' }]] });
    }
    // Plain commands and the few exact phrases that always mean the same thing are answered by code: instant and free, no model.
    const plain = this.deps.plain ? parsePlain(text) : null;
    if (plain) return this.plain(identity.userId, msg.chat.id, plain);
    if (!ai) return this.say(msg.chat.id, this.noAi());
    const content = text;
    await this.deps.enqueue(identity.userId, { kind: 'message', channel: 'telegram', externalId, blocks: [{ type: 'text', text: content }], receivedAt: this.now });
  }

  /** Whether there is a coach for this person: the server's (COACH_AI) or their own key. */
  private async aiFor(userId: string): Promise<boolean> {
    return this.deps.ai || (this.deps.keys ? await this.deps.keys.has(userId) : false);
  }

  private noAi(): string {
    return this.deps.keys ? NO_AI_REPLY_KEYS : NO_AI_REPLY;
  }

  /** /key: where to add one, what state it is in, or /key remove. */
  private async key(userId: string, chatId: number, arg: string | undefined): Promise<void> {
    const keys = this.deps.keys;
    if (!keys) return this.say(chatId, KEYS_OFF);
    if (arg?.toLowerCase() === 'remove') return this.say(chatId, (await keys.remove(userId)) ? KEY_REMOVED : NO_KEY);
    return this.say(chatId, keyStatus(await keys.info(userId), await keys.link(userId)));
  }

  /** A key in a message: the message is deleted where the app allows it, and the reply tells the person to revoke the key. Nothing is kept or passed on. */
  private async pasted(msg: TgMessage, externalId: string, provider: string): Promise<void> {
    const { api, keys, db } = this.deps;
    this.deps.waitUntil(api.deleteMessage(String(msg.chat.id), msg.message_id).catch(() => {}));
    const identity = await findIdentity(db, 'telegram', externalId);
    const link = identity && keys ? await keys.link(identity.userId) : undefined;
    return this.say(msg.chat.id, keyPasted(provider, link));
  }

  private plain(userId: string, chatId: number, command: PlainCommand): void {
    const send = async (reply: PlainReply) => {
      for (const part of renderReply({ type: 'text', text: reply.text, ...(reply.views ? { views: reply.views } : {}) }, this.deps.publicUrl)) await this.deps.api.sendMessage(String(chatId), part.text, part.markup);
    };
    this.deps.waitUntil(
      this.deps.plain!(userId, command).then(send, (e) => {
        console.error('plain command', command.kind, e instanceof Error ? e.message : String(e));
        return send({ text: 'That did not work. Try again, or tell me in words.' });
      }).catch(failed('plain reply')),
    );
  }

  private media(msg: TgMessage): MediaRef | 'too_big' | 'too_long' | undefined {
    const photo = msg.photo?.at(-1);
    if (photo) return (photo.file_size ?? 0) > MAX_PHOTO_BYTES ? 'too_big' : { type: 'media', media: 'photo', fileId: photo.file_id };
    if (msg.voice) return msg.voice.duration > MAX_VOICE_SECONDS ? 'too_long' : { type: 'media', media: 'voice', fileId: msg.voice.file_id, durationS: msg.voice.duration };
    return undefined;
  }

  private async stranger(chatId: number, externalId: string, name: string | null, text: string | undefined, cmd: string | undefined): Promise<void> {
    const { db } = this.deps;
    if (cmd === 'cancel') {
      await cancelLinking(db, 'telegram', externalId);
      return this.say(chatId, CANCELLED);
    }
    if (cmd === 'start') {
      await beginLinking(db, 'telegram', externalId, name, this.now);
      return this.say(chatId, ASK_EMAIL);
    }
    // The email and the code are typed as ordinary messages.
    if (text && !cmd) {
      const r = await handleLinkingText({ db, mailer: this.deps.mailer, publicUrl: this.deps.publicUrl, ai: this.deps.ai, keys: this.deps.keys !== undefined, now: () => this.now, log: (e, d) => console.log('link', e, JSON.stringify(d)) }, 'telegram', externalId, text);
      if (r) {
        this.say(chatId, r.text);
        if (r.linked) await this.complete(chatId, externalId, r.linked.userId, r.linked.displayName);
        return;
      }
    }
    // Anyone else is told, every time, that they are not connected and how to connect. A fixed text and no model call, so it costs nothing, and it is one answer
    // to one message: nobody can make the bot say more than they send. (Once an hour left people typing /week into silence.)
    this.say(chatId, NOT_CONNECTED);
  }

  /**
   * A link made in Claude. Opening it only asks which account it would connect (and Yes uses the code): otherwise anyone could send someone
   * their own link, and the chat of whoever pressed Start would end up on the sender's account.
   */
  private async linkWithCode(chatId: number, externalId: string, name: string | null, code: string, confirmed: boolean): Promise<void> {
    const { db } = this.deps;
    if (!confirmed) {
      const userId = await peekLinkToken(db, 'telegram', code, this.now);
      const user = userId ? await findUser(db, userId) : null;
      if (!user) return this.say(chatId, BAD_LINK);
      const current = await findIdentity(db, 'telegram', externalId);
      const from = current && current.userId !== user.id ? await findUser(db, current.userId) : null;
      return this.say(chatId, confirmLink(maskEmail(user.email), from ? maskEmail(from.email) : undefined), { inline_keyboard: [[{ text: 'Yes, connect', callback_data: `l:y:${code}` }, { text: 'No', callback_data: 'l:n' }]] });
    }
    const userId = await consumeLinkToken(db, 'telegram', code, this.now);
    if (!userId) return this.say(chatId, BAD_LINK);
    this.say(chatId, 'You are connected to Fitwell.');
    await this.complete(chatId, externalId, userId, name);
  }

  /** The account is linked: the old chat of this person is told, and the coach says hello (and starts the setup for a new account). */
  private async complete(_chatId: number, externalId: string, userId: string, name: string | null): Promise<void> {
    const { db } = this.deps;
    const { replaced } = await linkIdentity(db, userId, 'telegram', externalId, name, this.now);
    if (replaced) this.say(replaced.externalId, MOVED);
    await cancelLinking(db, 'telegram', externalId);
    // With a coach it says hello (and starts the setup for a new account); without one, the person is told what the bot does.
    if (!this.deps.ai) return this.say(externalId, HELP_NO_AI);
    await this.deps.enqueue(userId, { kind: 'message', channel: 'telegram', externalId, blocks: [{ type: 'text', text: JUST_CONNECTED }], receivedAt: this.now });
  }
}
