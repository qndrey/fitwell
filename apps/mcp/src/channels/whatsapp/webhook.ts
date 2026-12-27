// /channels/whatsapp: WhatsApp delivers every message and button tap here. Answered with 200 at once; the work is handed to the person's conversation (a
// Durable Object) or done in the background, so a slow model never makes Meta deliver the same message again.
//
//   GET   Meta's handshake when the webhook is set in its console: the verify token comes back as a check, and the challenge is answered
//   POST  signed with the app secret (X-Hub-Signature-256) over the exact bytes of the body
//
// Who may do what:
//   anyone          start (or /start) to link by an emailed code, the answers to that, cancel, privacy
//   a linked person everything else: the coach, today, week, help, stop, resume, unlink
// A stranger never reaches the model. WhatsApp has no slash menu: people write words, so a message that is exactly one of the commands counts as it.
import type { Mailer } from '../../auth/mailer';
import { sameDigest, sha256 } from '../../auth/secrets';
import type { Inbound } from '../../coach/conversation';
import type { KeyInfo } from '../../coach/keys';
import { keyIn } from '../../coach/providers/keyPatterns';
import { claimInbound, findIdentity, identitiesOf, linkIdentity, setNotify, touchInbound, unlinkIdentity } from '../../data/channels';
import { ASK_EMAIL, beginLinking, cancelLinking, CANCELLED, handleLinkingText } from '../linking';
import { parsePlain, type PlainCommand, type PlainReply } from '../plain';
import { KEY_REMOVED, KEYS_OFF, keyStatus, NO_AI_REPLY, NO_AI_REPLY_KEYS, NO_KEY, NOT_CONNECTED, privacyText, RESUMED, STOPPED, TEXT_ONLY, UNLINKED, KEPT, ASK_UNLINK, JUST_CONNECTED } from '../telegram/webhook';
import type { MediaRef } from '../types';
import type { ReplyButton, WhatsAppApi } from './api';
import { splitText } from './render';
import { sendViews, type ViewLinks } from './views';

export const HELP_NO_AI =
  'I send your reminders and summaries and show you your Fitwell data. Write "today", "week" or "streak" for how you are doing, "water 250" to add water, or "same as yesterday" to repeat a meal. To log or plan anything else, use Fitwell in Claude or ChatGPT. "stop" pauses reminders, "unlink" disconnects this chat, "privacy" shows how your data is used.';
export const HELP =
  'I am the Fitwell coach, an AI. Tell me what you ate or how you trained, ask what to eat or lift today, or ask how your week is going. Write "today" for the day so far, "week" and "streak" for how you are doing, "water 250" to add water, "stop" to pause reminders, "unlink" to disconnect this chat, "privacy" for how your data is used.';
export const CONNECTED_NO_AI = `You are connected. ${HELP_NO_AI}`;
/** What a view's command answers where links are not set up: the views open as links from WhatsApp, and in the Telegram Mini App. */
export const NO_VIEWS = 'The charts, the meal plan and the workout player open in the Fitwell chat in Telegram, or in Claude or ChatGPT. Here I can answer in words: "today", "week" and "streak".';
export const MOVED = 'This chat is no longer connected to your Fitwell account: you connected another WhatsApp number. Write "start" if that was not you.';
export const keyPastedHere = (provider: string, link?: string) =>
  `That looks like a ${provider} API key. WhatsApp does not let me delete your message, so please delete it yourself (hold the message, then Delete for everyone), and treat the key as leaked: revoke it in your ${provider} console now. ${provider === 'Anthropic' && link ? `To use your own key safely, create a new one and add it on this page (it is not read in the chat): ${link}` : 'Keys are never added in the chat.'}`;

const helpFor = (ai: boolean) => (ai ? HELP : HELP_NO_AI);

interface WaMessage {
  id: string;
  from: string;
  type: string;
  text?: { body?: string };
  image?: { id: string; caption?: string };
  audio?: { id: string };
  interactive?: { type?: string; button_reply?: { id?: string }; list_reply?: { id?: string } };
}
interface WaValue {
  metadata?: { phone_number_id?: string };
  contacts?: { wa_id?: string; profile?: { name?: string } }[];
  messages?: WaMessage[];
}
interface WaPayload {
  object?: string;
  entry?: { changes?: { field?: string; value?: WaValue }[] }[];
}

export interface WhatsAppDeps {
  db: D1Database;
  /** WHATSAPP_VERIFY_TOKEN: what was typed in Meta's console, answered back in the handshake. */
  verifyToken: string;
  /** WHATSAPP_APP_SECRET: signs every delivery. */
  appSecret: string;
  /** WHATSAPP_PHONE_ID: only deliveries for this number are taken. */
  phoneId: string;
  api: WhatsAppApi;
  mailer: Mailer;
  /** Whether there is an AI behind the chat (COACH_AI). Off: free text, photos and voice get a fixed reply. */
  ai: boolean;
  /** A person's own API key, when the server can store one (see the Telegram connector). */
  keys?: {
    link(userId: string): Promise<string>;
    info(userId: string): Promise<KeyInfo | null>;
    remove(userId: string): Promise<boolean>;
    has(userId: string): Promise<boolean>;
  };
  plain?(userId: string, command: PlainCommand): Promise<PlainReply>;
  /** Where the views open from (links with a signed pass). Without it the views are not offered. */
  viewLinks?: ViewLinks;
  publicUrl: string;
  enqueue(userId: string, item: Inbound): Promise<void>;
  forget(userId: string): Promise<void>;
  waitUntil(p: Promise<unknown>): void;
  now?: () => number;
}

/** HMAC-SHA256 as hex over the exact bytes received. */
async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The commands, as slash text. WhatsApp has no command menu, so a message that is exactly a command word (or "water 250") counts as that command.
 * Anything longer is the person talking, and goes to the coach or to the linking.
 */
const BARE = /^(start|connect|help|stop|resume|unlink|privacy|cancel|today|week|streaks?|dashboard|mealplan|plan|shopping|workouts?|key(?: remove)?|water(?: \d{2,4}(?: ?ml)?)?)$/;
export function asCommand(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  if (t.startsWith('/')) return t;
  return BARE.test(t) ? `/${t === 'connect' ? 'start' : t}` : null;
}

const command = (slash: string | null) => {
  const m = /^\/([a-z_]+)(?:\s+(\S+))?/.exec(slash ?? '');
  return m ? { name: m[1]!, arg: m[2] } : undefined;
};

const sameSecret = async (a: string, b: string) => sameDigest(await sha256(a), await sha256(b));

export async function handleWhatsApp(request: Request, deps: WhatsAppDeps): Promise<Response> {
  if (request.method === 'GET') {
    const q = new URL(request.url).searchParams;
    const ok = q.get('hub.mode') === 'subscribe' && (await sameSecret(q.get('hub.verify_token') ?? '', deps.verifyToken));
    return ok ? new Response(q.get('hub.challenge') ?? '', { headers: { 'content-type': 'text/plain' } }) : new Response('Forbidden', { status: 403 });
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  // The signature is over the bytes as they came: the body is read as text once, checked, and only then parsed.
  const raw = await request.text();
  const sent = request.headers.get('X-Hub-Signature-256') ?? '';
  if (!(await sameSecret(sent, `sha256=${await hmacHex(deps.appSecret, raw)}`))) return new Response('Unauthorized', { status: 401 });
  let payload: WaPayload;
  try {
    payload = JSON.parse(raw) as WaPayload;
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  if (payload.object !== 'whatsapp_business_account') return new Response('ok');

  const now = deps.now?.() ?? Date.now();
  const ctx = new Ctx(deps, now);
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (change.field !== 'messages' || value?.metadata?.phone_number_id !== deps.phoneId) continue;
      for (const msg of value.messages ?? []) {
        if (!msg.id || !msg.from) continue;
        // A repeated delivery is already being handled.
        if (!(await claimInbound(deps.db, 'whatsapp', msg.id, now))) continue;
        await ctx.message(msg, value.contacts?.find((c) => c.wa_id === msg.from)?.profile?.name ?? null);
      }
    }
  }
  return new Response('ok');
}

class Ctx {
  constructor(
    private readonly deps: WhatsAppDeps,
    private readonly now: number,
  ) {}

  private fail(what: string) {
    return (e: unknown) => console.error('whatsapp', what, 'failed:', e instanceof Error ? e.message : 'unknown');
  }

  /** A plain message in the background (the answer to Meta goes first). */
  private say(to: string, text: string) {
    this.deps.waitUntil(
      (async () => {
        for (const part of splitText(text)) await this.deps.api.sendText(to, part);
      })().catch(this.fail('sendText')),
    );
  }

  private buttons(to: string, text: string, buttons: ReplyButton[]) {
    this.deps.waitUntil(this.deps.api.sendButtons(to, text, buttons).catch(this.fail('sendButtons')));
  }

  /** Blue ticks and "typing…" for a message a model is about to answer. Best effort. */
  private typing(messageId: string) {
    this.deps.waitUntil(this.deps.api.markRead(messageId, true).catch(this.fail('markRead')));
  }

  private async aiFor(userId: string): Promise<boolean> {
    return this.deps.ai || (this.deps.keys ? await this.deps.keys.has(userId) : false);
  }

  private noAi(): string {
    return this.deps.keys ? NO_AI_REPLY_KEYS : NO_AI_REPLY;
  }

  async message(msg: WaMessage, name: string | null): Promise<void> {
    const { db } = this.deps;
    const externalId = msg.from;
    if (msg.type === 'interactive') return this.tapped(msg, externalId);
    const text = (msg.type === 'text' ? msg.text?.body : msg.type === 'image' ? msg.image?.caption : undefined)?.trim();
    const slash = text ? asCommand(text) : null;
    const cmd = command(slash);

    // An API key pasted into the chat: it cannot be deleted from here, so the person is told to, and to revoke the key. Never read, kept or passed on.
    const pasted = keyIn(text);
    if (pasted) return this.pasted(externalId, pasted);
    // The privacy notice is for everyone, linked or not: it is what someone reads before deciding to connect.
    if (cmd?.name === 'privacy') return this.say(externalId, privacyText(this.deps.publicUrl));

    const identity = await findIdentity(db, 'whatsapp', externalId);
    if (!identity) return this.stranger(externalId, name, text, cmd?.name);

    // Their last message opens the 24-hour window in which Fitwell may write first (reminders): see canTextFirst.
    await touchInbound(db, 'whatsapp', externalId, this.now);
    const ai = await this.aiFor(identity.userId);
    const media: MediaRef | undefined = msg.type === 'image' && msg.image ? { type: 'media', media: 'photo', fileId: msg.image.id } : msg.type === 'audio' && msg.audio ? { type: 'media', media: 'voice', fileId: msg.audio.id } : undefined;
    if (media) {
      if (!ai) return this.say(externalId, this.noAi());
      this.typing(msg.id);
      return this.deps.enqueue(identity.userId, { kind: 'message', channel: 'whatsapp', externalId, blocks: [...(text ? [{ type: 'text' as const, text }] : []), media], receivedAt: this.now });
    }
    if (!text) return this.say(externalId, msg.type === 'reaction' ? '' : TEXT_ONLY);

    switch (cmd?.name) {
      case 'start':
      case 'help':
        return this.say(externalId, helpFor(ai));
      case 'stop':
        await db.prepare("UPDATE channel_identities SET notify = 0 WHERE channel = 'whatsapp' AND external_id = ?").bind(externalId).run();
        return this.say(externalId, STOPPED);
      case 'resume':
        await setNotify(db, identity.userId, 'whatsapp', true);
        return this.say(externalId, RESUMED);
      case 'unlink':
        return this.buttons(externalId, ASK_UNLINK, [{ id: 'u:y', title: 'Disconnect' }, { id: 'u:n', title: 'Keep' }]);
      case 'key':
        return this.key(identity.userId, externalId, cmd.arg);
    }
    // Commands and the few exact phrases that always mean the same thing are answered by code: instant and free, no model.
    const plain = this.deps.plain ? parsePlain(slash ?? text) : null;
    if (plain) return this.plain(identity.userId, externalId, plain);
    if (!ai) return this.say(externalId, this.noAi());
    this.typing(msg.id);
    await this.deps.enqueue(identity.userId, { kind: 'message', channel: 'whatsapp', externalId, blocks: [{ type: 'text', text }], receivedAt: this.now });
  }

  /** A tap on a button: the answer to a change waiting for a yes, or to the question about disconnecting. */
  private async tapped(msg: WaMessage, externalId: string): Promise<void> {
    const { db } = this.deps;
    const id = msg.interactive?.button_reply?.id ?? msg.interactive?.list_reply?.id ?? '';
    const identity = await findIdentity(db, 'whatsapp', externalId);
    if (!identity) return this.say(externalId, NOT_CONNECTED);
    await touchInbound(db, 'whatsapp', externalId, this.now);
    const u = /^u:([yn])$/.exec(id);
    if (u) {
      if (u[1] === 'n') return this.say(externalId, KEPT);
      await unlinkIdentity(db, identity.userId, 'whatsapp');
      if ((await identitiesOf(db, identity.userId)).length === 0) await this.deps.forget(identity.userId);
      return this.say(externalId, UNLINKED);
    }
    const c = /^c:([yn]):(.+)$/.exec(id);
    if (!c || !(await this.aiFor(identity.userId))) return; // no coach, so no question is waiting for a yes
    this.typing(msg.id);
    await this.deps.enqueue(identity.userId, { kind: 'answer', channel: 'whatsapp', externalId, yes: c[1] === 'y', id: c[2]!, receivedAt: this.now });
  }

  private plain(userId: string, to: string, command: PlainCommand): void {
    // The views open as a link to the same page the Telegram Mini App shows; without the means to sign one there is nothing to open.
    if ((command.kind === 'view' || command.kind === 'workout') && !this.deps.viewLinks) return this.say(to, NO_VIEWS);
    this.deps.waitUntil(
      this.deps.plain!(userId, command)
        .then(
          async (reply) => {
            for (const part of splitText(reply.text)) await this.deps.api.sendText(to, part);
            await sendViews(this.deps.api, to, reply.views ?? [], this.deps.viewLinks);
          },
          (e) => {
            console.error('plain command', command.kind, e instanceof Error ? e.message : String(e));
            this.say(to, 'That did not work. Try again, or tell me in words.');
          },
        )
        .catch(this.fail('plain reply')),
    );
  }

  /** "key": where to add one, what state it is in, or "key remove". */
  private async key(userId: string, to: string, arg: string | undefined): Promise<void> {
    const keys = this.deps.keys;
    if (!keys) return this.say(to, KEYS_OFF);
    if (arg?.toLowerCase() === 'remove') return this.say(to, (await keys.remove(userId)) ? KEY_REMOVED : NO_KEY);
    return this.say(to, keyStatus(await keys.info(userId), await keys.link(userId)));
  }

  private async pasted(externalId: string, provider: string): Promise<void> {
    const { keys, db } = this.deps;
    const identity = await findIdentity(db, 'whatsapp', externalId);
    const link = identity && keys ? await keys.link(identity.userId) : undefined;
    return this.say(externalId, keyPastedHere(provider, link));
  }

  private async stranger(externalId: string, name: string | null, text: string | undefined, cmd: string | undefined): Promise<void> {
    const { db } = this.deps;
    if (cmd === 'cancel') {
      await cancelLinking(db, 'whatsapp', externalId);
      return this.say(externalId, CANCELLED);
    }
    if (cmd === 'start') {
      await beginLinking(db, 'whatsapp', externalId, name, this.now);
      return this.say(externalId, ASK_EMAIL);
    }
    // The email and the code are typed as ordinary messages.
    if (text && !cmd) {
      const r = await handleLinkingText({ db, mailer: this.deps.mailer, publicUrl: this.deps.publicUrl, ai: this.deps.ai, keys: this.deps.keys !== undefined, now: () => this.now, log: (e, d) => console.log('link', e, JSON.stringify(d)) }, 'whatsapp', externalId, text);
      if (r) {
        this.say(externalId, r.text);
        if (r.linked) await this.complete(externalId, r.linked.userId, r.linked.displayName);
        return;
      }
    }
    // Anyone else is told, every time, that they are not connected and how to connect: one answer to one message.
    this.say(externalId, NOT_CONNECTED);
  }

  /** The account is linked: an earlier WhatsApp chat of this person is told, and the coach says hello (and starts the setup for a new account). */
  private async complete(externalId: string, userId: string, name: string | null): Promise<void> {
    const { db } = this.deps;
    const { replaced } = await linkIdentity(db, userId, 'whatsapp', externalId, name, this.now);
    if (replaced) this.say(replaced.externalId, MOVED);
    await cancelLinking(db, 'whatsapp', externalId);
    // With a coach it says hello; without one, the person is told what the bot does.
    if (!this.deps.ai) return this.say(externalId, CONNECTED_NO_AI);
    await this.deps.enqueue(userId, { kind: 'message', channel: 'whatsapp', externalId, blocks: [{ type: 'text', text: JUST_CONNECTED }], receivedAt: this.now });
  }
}

