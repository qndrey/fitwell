// The chat apps without an AI (T12, the default): the bot sends reminders and summaries, shows the person's own data and runs fixed commands. Nothing is
// read by a model, nothing goes to an AI provider, and nothing says otherwise.
import { describe, expect, it } from 'vitest';
import { privacyBody, termsBody } from '../src/auth/pages';
import { AI_OFF_REPLY, aiOn } from '../src/coach/ai';
import { runPlain } from '../src/channels/plain';
import { TelegramApi } from '../src/channels/telegram/api';
import { CONNECTED_NO_AI, handleTelegram, HELP, HELP_NO_AI, NO_AI_REPLY, NOT_CONNECTED, type TelegramDeps } from '../src/channels/telegram/webhook';
import type { Inbound } from '../src/coach/conversation';
import { createLinkToken, findIdentity, linkIdentity } from '../src/data/channels';
import { cachedOff } from '../src/data/offCache';
import { inviteUser } from '../src/data/users';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';
import { answer, rig, say, text } from './support/conversationKit';
import { offlineOff, signedInUser } from './support/mcp';

async function bot(ai = false) {
  const { env } = createTestEnv();
  const ana = await signedInUser(env, 'ana@example.com');
  await linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const api = new TelegramApi('T', (async (url: string, init: { body: string }) => (calls.push({ method: url.split('/').pop()!, body: JSON.parse(init.body) }), new Response(JSON.stringify({ ok: true, result: { message_id: 1 } })))) as unknown as typeof fetch);
  const queued: Inbound[] = [];
  const mails: { to: string; text: string }[] = [];
  const background: Promise<unknown>[] = [];
  const serverDeps = () => ({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user: ana, deleteAccount: async () => {} });
  const deps: TelegramDeps = {
    db: env.DB, secret: 's', api, ai, publicUrl: 'https://mcp.fitwell.test', forget: async () => {},
    mailer: { send: async (m) => void mails.push({ to: m.to, text: m.text }) },
    plain: (userId, cmd) => runPlain({ db: env.DB, serverDeps }, userId, cmd),
    enqueue: async (_u, item) => void queued.push(item), waitUntil: (p) => void background.push(p),
  };
  let n = 0;
  const post = async (update: object) => {
    await handleTelegram(new Request('https://x', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 's' }, body: JSON.stringify({ update_id: ++n, ...update }) }), deps);
    await Promise.all(background.splice(0));
  };
  const msg = (extra: object, from = 1001) => ({ message: { message_id: 1, from: { id: from, first_name: 'X' }, chat: { id: from, type: 'private' }, ...extra } });
  const say = (t: string, from = 1001) => post(msg({ text: t }, from));
  const said = () => calls.filter((c) => c.method === 'sendMessage').map((c) => String(c.body.text));
  return { env, ana, calls, queued, mails, post, msg, say, said };
}

describe('aiOn', () => {
  it('is on only when COACH_AI is exactly "on": anything else, or nothing, is off', () => {
    expect(aiOn({})).toBe(false);
    expect(aiOn({ COACH_AI: 'off' })).toBe(false);
    expect(aiOn({ COACH_AI: 'ON' })).toBe(false);
    expect(aiOn({ COACH_AI: 'true' })).toBe(false);
    expect(aiOn({ COACH_AI: '' })).toBe(false);
    expect(aiOn({ COACH_AI: 'on' })).toBe(true);
  });
});

describe('the bot with no AI', () => {
  it('answers free text with what it can do, and hands nothing to a coach', async () => {
    const b = await bot();
    await b.say('had 2 eggs for breakfast');
    await b.say('what should I eat tonight?');
    expect(b.said()).toEqual([NO_AI_REPLY, NO_AI_REPLY]);
    expect(b.queued).toEqual([]);
    expect(NO_AI_REPLY).toContain('/today');
    expect(NO_AI_REPLY).toContain('Claude or ChatGPT');
  });

  it('answers a photo, a voice note and a sticker the same way, without fetching them', async () => {
    const b = await bot();
    await b.post(b.msg({ photo: [{ file_id: 'p', file_size: 10 }] }));
    await b.post(b.msg({ voice: { file_id: 'v', duration: 5 } }));
    await b.post(b.msg({ sticker: { file_id: 's' } }));
    expect(b.said()).toEqual([NO_AI_REPLY, NO_AI_REPLY, NO_AI_REPLY]);
    expect(b.calls.map((c) => c.method).filter((m) => m !== 'sendMessage')).toEqual([]);
    expect(b.queued).toEqual([]);
  });

  it('still runs every plain command, which is what the bot is for', async () => {
    const b = await bot();
    await b.say('/today');
    await b.say('/water 300');
    await b.say('/week');
    expect(b.said()[0]).toMatch(/^Today so far:/);
    expect(b.said()[1]).toBe('Added 300 ml of water.');
    expect(b.said()[2]).toMatch(/^Your week,/);
    await b.say('/dashboard');
    expect(b.calls.at(-1)!.body.reply_markup).toEqual({ inline_keyboard: [[{ text: 'Dashboard', web_app: { url: 'https://mcp.fitwell.test/app/view?v=dashboard' } }]] });
  });

  it('says in /help and /start that it is not an AI, and what it does', async () => {
    const b = await bot();
    await b.say('/help');
    await b.say('/start');
    expect(b.said()).toEqual([HELP_NO_AI, HELP_NO_AI]);
    expect(HELP_NO_AI).not.toMatch(/I am the Fitwell coach|Tell me what you ate/);
    expect(HELP_NO_AI).toContain('/stop');
    expect(HELP_NO_AI).toContain('/privacy');
  });

  it('ignores a Yes or No button: there is no coach to have asked', async () => {
    const b = await bot();
    await b.post({ callback_query: { id: 'q', from: { id: 1001 }, data: 'c:y:toolu_1', message: { message_id: 9, chat: { id: 1001, type: 'private' } } } });
    expect(b.queued).toEqual([]);
  });

  it('keeps /stop, /unlink and /privacy', async () => {
    const b = await bot();
    await b.say('/stop');
    await b.say('/privacy');
    expect((await findIdentity(b.env.DB, 'telegram', '1001'))?.notify).toBe(false);
    expect(b.said().at(-1)).toContain('https://mcp.fitwell.test/privacy');
  });

  it('treats a stranger as before', async () => {
    const b = await bot();
    await b.say('hello', 9999);
    expect(b.said()).toEqual([NOT_CONNECTED]);
  });

  it('is unchanged when the AI is on: the same message goes to the coach', async () => {
    const b = await bot(true);
    await b.say('had 2 eggs');
    expect(b.queued).toHaveLength(1);
    await b.say('/help');
    expect(b.said()).toEqual([HELP]);
  });
});

describe('connecting with no AI', () => {
  it('after a link made in Claude (and a Yes), says what the bot does instead of asking a coach to say hello', async () => {
    const b = await bot();
    const bo = await signedInUser(b.env, 'bo@example.com');
    const token = await createLinkToken(b.env.DB, bo.id, 'telegram');
    await b.say(`/start ${token}`, 4242);
    await b.post({ callback_query: { id: 'q', from: { id: 4242, first_name: 'Bo' }, data: `l:y:${token}`, message: { message_id: 9, chat: { id: 4242, type: 'private' } } } });
    expect((await findIdentity(b.env.DB, 'telegram', '4242'))?.userId).toBe(bo.id);
    expect(b.said().at(-1)).toBe(HELP_NO_AI);
    expect(b.queued).toEqual([]);
  });

  it('a friend who never used Claude is asked to agree to something true: no AI, nothing sent to one', async () => {
    const b = await bot();
    await inviteUser(b.env.DB, 'friend@example.com');
    await b.say('/start', 4242);
    await b.say('friend@example.com', 4242);
    const code = /code for Telegram is (\d{6})/.exec(b.mails[0]!.text)![1]!;
    await b.say(code, 4242);
    const ask = b.said().at(-1)!;
    expect(ask).toContain('There is no AI in this chat');
    expect(ask).not.toMatch(/outside the EU|sent to an AI model|I am an AI/);
    await b.say('agree', 4242);
    expect(b.said().at(-1)).toBe(HELP_NO_AI);
    expect(CONNECTED_NO_AI).toContain('You are connected');
    expect(b.queued).toEqual([]);
  });
});

describe('the conversation, as a backstop', () => {
  it('answers a message that reaches it with the fixed reply, and calls no model', async () => {
    const r = await rig([say('this must not be asked')]);
    // The rig's parts have no switch: build one with the AI off.
    (r.conv as unknown as { parts: { enabled?: boolean } }).parts.enabled = false;
    await r.conv.enqueue(text('had an apple'));
    await r.conv.enqueue(answer(true));
    await r.conv.process();
    expect(r.requests).toEqual([]);
    expect(r.used).toEqual([]);
    expect(r.sent.map((s) => s.reply)).toEqual([{ type: 'text', text: AI_OFF_REPLY }, { type: 'text', text: AI_OFF_REPLY }]);
  });
});

describe('what the privacy notice and terms say', () => {
  const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('with no AI: nothing goes to an AI model, and no AI is promised', () => {
    const p = plain(privacyBody('hello@fitwell.test', false));
    expect(p).toContain('Nothing you write to the bot is sent to an AI model or to any AI provider');
    expect(p).toContain('Telegram');
    expect(p).toContain('not end-to-end encrypted');
    expect(p).not.toMatch(/Anthropic|Workers AI|outside the EU, under its own terms/);
    expect(p).toContain('If an AI coach is ever switched on in chat, this notice will say so');
    const t = plain(termsBody('hello@fitwell.test', false));
    expect(t).toContain('it is not an AI');
    expect(t).not.toContain('an AI, not a person');
  });

  it('with an AI: the full description of where a chat goes', () => {
    const p = plain(privacyBody('hello@fitwell.test', true));
    expect(p).toContain('Anthropic');
    expect(p).toContain('outside the EU');
    expect(plain(termsBody('hello@fitwell.test', true))).toContain('an AI, not a person');
  });

  it('are served by the Worker according to COACH_AI: off by default, on when it is on', async () => {
    const off = createTestEnv().env;
    const on = createTestEnv({ COACH_AI: 'on' } as unknown as Partial<Env>).env;
    const get = async (env: Env, path: string) => plain(await (await worker.fetch(new Request(`https://mcp.fitwell.test${path}`), env, ctx)).text());
    expect(await get(off, '/privacy')).toContain('Nothing you write to the bot is sent to an AI model');
    expect(await get(off, '/privacy')).not.toContain('Anthropic');
    expect(await get(on, '/privacy')).toContain('Anthropic');
    expect(await get(off, '/terms')).toContain('it is not an AI');
    expect(await get(on, '/terms')).toContain('an AI, not a person');
  });
});
