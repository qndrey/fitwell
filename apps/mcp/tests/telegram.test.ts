import { describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { TelegramApi, TelegramError } from '../src/channels/telegram/api';
import { telegramSender } from '../src/channels/telegram';
import { escapeHtml, MAX_TEXT, renderReply, splitHtml, toHtml } from '../src/channels/telegram/render';
import { MAX_PHOTO_BYTES, PHOTO_TOO_BIG, VOICE_TOO_LONG } from '../src/channels/telegram/media';
import { handleTelegram, HELP, NOT_CONNECTED, TEXT_ONLY, type TelegramDeps } from '../src/channels/telegram/webhook';
import type { Inbound } from '../src/coach/conversation';
import type { Mail } from '../src/auth/mailer';
import { consumeLinkToken, createLinkToken, findIdentity, identitiesOf, linkIdentity } from '../src/data/channels';
import { inviteUser } from '../src/data/users';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

describe('rendering', () => {
  it('escapes what Telegram would read as markup', () => {
    expect(escapeHtml('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
    expect(toHtml('<script>alert(1)</script> & <a href="x">link</a>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &lt;a href="x"&gt;link&lt;/a&gt;');
  });

  it('lets only balanced <b> and <i> through', () => {
    expect(toHtml('Logged <b>300 g</b> of <i>rice</i>.')).toBe('Logged <b>300 g</b> of <i>rice</i>.');
    // An unclosed or crossed tag would make Telegram refuse the message: all tags are dropped.
    expect(toHtml('Logged <b>300 g of rice.')).toBe('Logged &lt;b&gt;300 g of rice.');
    expect(toHtml('<b>one <i>two</b> three</i>')).toBe('&lt;b&gt;one &lt;i&gt;two&lt;/b&gt; three&lt;/i&gt;');
    expect(toHtml('stray </b> close')).toBe('stray &lt;/b&gt; close');
  });

  it('splits a long text at paragraph breaks, under the limit, losing nothing', () => {
    const para = 'word '.repeat(300).trim();
    const text = [para, para, para, para].join('\n\n');
    const parts = splitHtml(text);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(MAX_TEXT);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));
  });

  it('keeps even a wall of characters that grow when escaped under the limit', () => {
    const parts = splitHtml('&'.repeat(10_000));
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(MAX_TEXT);
    expect(parts.join('').replace(/&amp;/g, '&').length).toBe(10_000);
  });

  it('sends nothing for an empty text', () => {
    expect(splitHtml('   ')).toEqual([]);
  });

  it('puts the real action and Yes/No buttons on a confirmation', () => {
    const out = renderReply({ type: 'confirm', text: "I'll set 1 Dec to 80 kg. OK?", action: 'log body (weight_kg: 80, day: 2026-12-01)', id: 'toolu_01ABC' });
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toBe("I'll set 1 Dec to 80 kg. OK?\n\n<b>Will run:</b> <code>log body (weight_kg: 80, day: 2026-12-01)</code>");
    expect(out[0]!.markup).toEqual({ inline_keyboard: [[{ text: 'Yes', callback_data: 'c:y:toolu_01ABC' }, { text: 'No', callback_data: 'c:n:toolu_01ABC' }]] });
    expect(Buffer.byteLength(out[0]!.markup!.inline_keyboard[0]![0]!.callback_data!)).toBeLessThanOrEqual(64);
  });

  it('escapes the action, so what the tool was given cannot become markup', () => {
    const [m] = renderReply({ type: 'confirm', text: 'OK?', action: 'send to friend (note: <b>hi</b> & bye)', id: 'x' });
    expect(m!.text).toContain('<code>send to friend (note: &lt;b&gt;hi&lt;/b&gt; &amp; bye)</code>');
  });

  it('still asks when the model wrote nothing, and the buttons go on the last message of a long one', () => {
    const [bare] = renderReply({ type: 'confirm', text: '', action: 'delete item (id: 3)', id: 'x' });
    expect(bare!.text).toBe('Do this?\n\n<b>Will run:</b> <code>delete item (id: 3)</code>');
    const long = renderReply({ type: 'confirm', text: ['a'.repeat(3000), 'b'.repeat(3000)].join('\n\n'), action: 'x', id: 'x' });
    expect(long.length).toBeGreaterThan(1);
    expect(long.slice(0, -1).every((p) => !p.markup)).toBe(true);
    expect(long.at(-1)!.markup).toBeDefined();
    for (const p of long) expect(p.text.length).toBeLessThanOrEqual(MAX_TEXT);
  });
});

/** A Telegram that records every call and answers ok (or an error for a method). */
function fakeTelegram(failures: Record<string, { code: number; description: string }> = {}) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const doFetch = (async (url: string, init: { body: string }) => {
    const method = url.split('/').pop()!;
    calls.push({ method, body: JSON.parse(init.body) });
    const fail = failures[method];
    return new Response(JSON.stringify(fail ? { ok: false, error_code: fail.code, description: fail.description } : { ok: true, result: method === 'sendMessage' ? { message_id: 7 } : true }));
  }) as unknown as typeof fetch;
  return { api: new TelegramApi('TOKEN', doFetch), calls };
}

describe('/privacy', () => {
  it('gives the privacy notice to anyone, connected or not, and never reaches the model', async () => {
    const h = await harness();
    await h.post(h.msg('/privacy', 1001));
    await h.post(h.msg('/privacy', 9999));
    const sent = h.tg.calls.filter((c) => c.method === 'sendMessage');
    expect(sent.map((c) => [c.body.chat_id, c.body.text])).toEqual([['1001', expect.stringContaining('https://mcp.fitwell.test/privacy')], ['9999', expect.stringContaining('https://mcp.fitwell.test/privacy')]]);
    expect(h.queued).toEqual([]);
  });
});

describe('the Telegram API client and sender', () => {
  it('calls the bot API with the token in the address and reads the result', async () => {
    const urls: string[] = [];
    const api = new TelegramApi('123:ABC', (async (url: string) => (urls.push(url), new Response(JSON.stringify({ ok: true, result: { id: 1, username: 'fitwell_bot' } })))) as unknown as typeof fetch);
    expect(await api.getMe()).toEqual({ id: 1, username: 'fitwell_bot' });
    expect(urls).toEqual(['https://api.telegram.org/bot123:ABC/getMe']);
  });

  it('turns an API refusal into an error that says what and why', async () => {
    const { api } = fakeTelegram({ sendMessage: { code: 400, description: 'Bad Request: message is too long' } });
    await expect(api.sendMessage('1', 'x')).rejects.toThrow(/sendMessage failed \(400\): Bad Request: message is too long/);
  });

  it('sends each part of a reply to the chat, with HTML on and no link previews', async () => {
    const { api, calls } = fakeTelegram();
    await telegramSender(api).send({ channel: 'telegram', externalId: '1001' }, { type: 'text', text: 'Logged <b>300 g</b>.' });
    expect(calls).toEqual([{ method: 'sendMessage', body: { chat_id: '1001', text: 'Logged <b>300 g</b>.', parse_mode: 'HTML', link_preview_options: { is_disabled: true } } }]);
  });

  it('shows typing', async () => {
    const { api, calls } = fakeTelegram();
    await telegramSender(api).typing!({ channel: 'telegram', externalId: '1001' });
    expect(calls[0]).toEqual({ method: 'sendChatAction', body: { chat_id: '1001', action: 'typing' } });
  });

  it('does not fail when the person has blocked the bot, but does for any other error', async () => {
    const blocked = fakeTelegram({ sendMessage: { code: 403, description: 'Forbidden: bot was blocked by the user' } });
    await expect(telegramSender(blocked.api).send({ channel: 'telegram', externalId: '1' }, { type: 'text', text: 'hi' })).resolves.toBeUndefined();
    const broken = fakeTelegram({ sendMessage: { code: 500, description: 'oops' } });
    await expect(telegramSender(broken.api).send({ channel: 'telegram', externalId: '1' }, { type: 'text', text: 'hi' })).rejects.toBeInstanceOf(TelegramError);
  });
});

const SECRET = 'a-long-random-webhook-secret-0123456789';

async function harness() {
  const { env } = createTestEnv();
  const ana = await signedInUser(env, 'ana@example.com');
  await linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
  const tg = fakeTelegram();
  const queued: { userId: string; item: Inbound }[] = [];
  const mails: Mail[] = [];
  const forgotten: string[] = [];
  const background: Promise<unknown>[] = [];
  let n = 100;
  const deps: TelegramDeps = { db: env.DB, secret: SECRET, api: tg.api, mailer: { send: async (m) => void mails.push(m) }, ai: true, publicUrl: 'https://mcp.fitwell.test', forget: async (id) => void forgotten.push(id), enqueue: async (userId, item) => void queued.push({ userId, item }), waitUntil: (p) => void background.push(p), now: () => 1_700_000_000_000 };
  const post = async (update: object, headers: Record<string, string> = { 'X-Telegram-Bot-Api-Secret-Token': SECRET }) => {
    const res = await handleTelegram(new Request('https://mcp.fitwell.test/channels/telegram', { method: 'POST', headers, body: JSON.stringify({ update_id: ++n, ...update }) }), deps);
    await Promise.all(background.splice(0));
    return res;
  };
  const msg = (text: string | undefined, from = 1001, extra: object = {}) => ({ message: { message_id: 5, from: { id: from, first_name: 'X' }, chat: { id: from, type: 'private' }, ...(text !== undefined ? { text } : {}), ...extra } });
  return { env, ana, tg, queued, mails, forgotten, post, msg, deps };
}

describe('the webhook', () => {
  it('refuses a request without the secret, with the wrong one, or that is not a POST', async () => {
    const h = await harness();
    expect((await h.post(h.msg('hi'), {})).status).toBe(401);
    expect((await h.post(h.msg('hi'), { 'X-Telegram-Bot-Api-Secret-Token': 'wrong' })).status).toBe(401);
    expect((await handleTelegram(new Request('https://x/channels/telegram'), h.deps)).status).toBe(405);
    expect(h.queued).toEqual([]);
    expect(h.tg.calls).toEqual([]);
  });

  it('hands a linked person\'s text to their conversation and answers 200 at once', async () => {
    const h = await harness();
    const res = await h.post(h.msg('had 300 g of rice'));
    expect(res.status).toBe(200);
    expect(h.queued).toEqual([{ userId: h.ana.id, item: { kind: 'message', channel: 'telegram', externalId: '1001', blocks: [{ type: 'text', text: 'had 300 g of rice' }], receivedAt: 1_700_000_000_000 } }]);
    expect(h.tg.calls).toEqual([]);
  });

  it('handles a repeated delivery once', async () => {
    const h = await harness();
    const body = { update_id: 555, ...h.msg('once') };
    for (let i = 0; i < 2; i++) await handleTelegram(new Request('https://x', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET }, body: JSON.stringify(body) }), h.deps);
    expect(h.queued).toHaveLength(1);
  });

  it('tells someone who is not connected so every time, with the same short text, and never calls the model', async () => {
    const h = await harness();
    await h.post(h.msg('hello', 9999));
    await h.post(h.msg('hello again', 9999));
    await h.post(h.msg('anyone?', 9999));
    expect(h.queued).toEqual([]);
    const sent = h.tg.calls.filter((c) => c.method === 'sendMessage');
    // One answer for each message, no more and no fewer.
    expect(sent.map((c) => c.body)).toEqual(Array(3).fill({ chat_id: '9999', text: NOT_CONNECTED, link_preview_options: { is_disabled: true } }));
  });

  it('does not leave a command from someone not connected in silence: /week, /today, /help and the rest get the same text', async () => {
    const h = await harness();
    for (const c of ['/week', '/today', '/streak', '/dashboard', '/help', '/water 250', '/unlink', '/stop']) await h.post(h.msg(c, 9999));
    expect(h.queued).toEqual([]);
    const sent = h.tg.calls.filter((c) => c.method === 'sendMessage').map((c) => c.body.text);
    expect(sent).toEqual(Array(8).fill(NOT_CONNECTED));
  });

  it('says in the text what to do: /start to connect, and where an account comes from', () => {
    expect(NOT_CONNECTED).toContain('/start');
    expect(NOT_CONNECTED).toMatch(/Claude or ChatGPT/);
    // Sign-up is open, so there is nothing to ask an invitation for.
    expect(NOT_CONNECTED).not.toMatch(/invit/i);
  });

  it('ignores groups, bots and updates it does not know', async () => {
    const h = await harness();
    await h.post({ message: { message_id: 1, from: { id: 1001 }, chat: { id: -5, type: 'group' }, text: 'hi' } });
    await h.post({ message: { message_id: 1, from: { id: 1001, is_bot: true }, chat: { id: 1001, type: 'private' }, text: 'hi' } });
    await h.post({ edited_message: { message_id: 1 } });
    expect(h.queued).toEqual([]);
    expect(h.tg.calls).toEqual([]);
  });

  it('answers /help and /start itself, without the coach', async () => {
    const h = await harness();
    await h.post(h.msg('/help'));
    await h.post(h.msg('/start'));
    expect(h.tg.calls.map((c) => c.body.text)).toEqual([HELP, HELP]);
    expect(h.queued).toEqual([]);
  });

  it('says what it cannot read when sent something else', async () => {
    const h = await harness();
    await h.post(h.msg(undefined, 1001, { sticker: { file_id: 's' } }));
    expect(h.tg.calls[0]!.body.text).toBe(TEXT_ONLY);
    expect(h.queued).toEqual([]);
  });

  it('hands a photo to the coach by reference (the largest size), with its caption', async () => {
    const h = await harness();
    await h.post(h.msg(undefined, 1001, { caption: 'my lunch', photo: [{ file_id: 'small', file_size: 900 }, { file_id: 'big', file_size: 90_000 }] }));
    expect(h.queued[0]!.item).toMatchObject({ kind: 'message', blocks: [{ type: 'text', text: 'my lunch' }, { type: 'media', media: 'photo', fileId: 'big' }] });
    // Nothing was downloaded here: that happens when the turn runs.
    expect(h.tg.calls).toEqual([]);
  });

  it('hands over a voice note with its length, and refuses one that is too long or a photo that is too big', async () => {
    const h = await harness();
    await h.post(h.msg(undefined, 1001, { voice: { file_id: 'v1', duration: 45 } }));
    expect(h.queued[0]!.item).toMatchObject({ blocks: [{ type: 'media', media: 'voice', fileId: 'v1', durationS: 45 }] });
    await h.post(h.msg(undefined, 1001, { voice: { file_id: 'v2', duration: 121 } }));
    await h.post(h.msg(undefined, 1001, { photo: [{ file_id: 'huge', file_size: MAX_PHOTO_BYTES + 1 }] }));
    expect(h.queued).toHaveLength(1);
    expect(h.tg.calls.map((c) => c.body.text)).toEqual([VOICE_TOO_LONG, PHOTO_TOO_BIG]);
  });

  it('does not take a stranger\'s photo or voice note', async () => {
    const h = await harness();
    await h.post(h.msg(undefined, 9999, { photo: [{ file_id: 'x', file_size: 10 }] }));
    expect(h.queued).toEqual([]);
    expect(h.tg.calls[0]!.body.text).toBe(NOT_CONNECTED);
  });

  it('turns a Yes or No button into an answer for that question, and takes the buttons off', async () => {
    const h = await harness();
    await h.post({ callback_query: { id: 'cb1', from: { id: 1001 }, data: 'c:y:toolu_01ABC', message: { message_id: 42, chat: { id: 1001, type: 'private' } } } });
    expect(h.queued[0]!.item).toMatchObject({ kind: 'answer', yes: true, id: 'toolu_01ABC', channel: 'telegram', externalId: '1001' });
    expect(h.tg.calls.map((c) => c.method).sort()).toEqual(['answerCallbackQuery', 'editMessageReplyMarkup']);
    await h.post({ callback_query: { id: 'cb2', from: { id: 1001 }, data: 'c:n:toolu_02', message: { message_id: 43, chat: { id: 1001, type: 'private' } } } });
    expect(h.queued[1]!.item).toMatchObject({ kind: 'answer', yes: false, id: 'toolu_02' });
  });

  it('ignores a button from a stranger or with data it did not make', async () => {
    const h = await harness();
    await h.post({ callback_query: { id: 'a', from: { id: 9999 }, data: 'c:y:x', message: { message_id: 1, chat: { id: 9999, type: 'private' } } } });
    await h.post({ callback_query: { id: 'b', from: { id: 1001 }, data: 'something else', message: { message_id: 1, chat: { id: 1001, type: 'private' } } } });
    expect(h.queued).toEqual([]);
  });
});

describe('the route in the Worker', () => {
  const run = (env: Env, init: RequestInit = { method: 'POST', body: '{}' }) => worker.fetch(new Request('https://mcp.fitwell.test/channels/telegram', init), env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);

  it('does not exist until the bot is set up', async () => {
    const { env } = createTestEnv();
    expect((await run(env)).status).toBe(404);
  });

  it('refuses what Telegram did not sign once it is', async () => {
    const { env } = createTestEnv({ TELEGRAM_BOT_TOKEN: '1:T', TELEGRAM_WEBHOOK_SECRET: SECRET } as Partial<Env>);
    expect((await run(env)).status).toBe(401);
    expect((await run(env, { method: 'POST', body: '{}', headers: { 'X-Telegram-Bot-Api-Secret-Token': SECRET } })).status).toBe(400);
  });
});

const texts = (h: Awaited<ReturnType<typeof harness>>) => h.tg.calls.filter((c) => c.method === 'sendMessage').map((c) => [c.body.chat_id, c.body.text]);
const codeIn = (m: Mail) => /code for Telegram is (\d{6})/.exec(m.text)![1]!;

describe('linking from a link made in Claude', () => {
  const tapLink = (h: Awaited<ReturnType<typeof harness>>, from: number, data: string) => h.post({ callback_query: { id: 'x', from: { id: from, first_name: 'X' }, data, message: { message_id: 9, chat: { id: from, type: 'private' } } } });

  it('asks which account it would connect, and links only on Yes, then has the coach say hello', async () => {
    const h = await harness();
    const bo = await signedInUser(h.env, 'bo.smith@example.com');
    const token = await createLinkToken(h.env.DB, bo.id, 'telegram');
    await h.post(h.msg(`/start ${token}`, 4242));
    // Opening the link changes nothing: it shows the account, masked, with the choice.
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
    const ask = h.tg.calls.find((c) => c.method === 'sendMessage')!;
    expect(ask.body.text).toContain('b*******@example.com');
    expect(String(ask.body.text)).not.toContain('bo.smith');
    expect(ask.body.reply_markup).toEqual({ inline_keyboard: [[{ text: 'Yes, connect', callback_data: `l:y:${token}` }, { text: 'No', callback_data: 'l:n' }]] });
    expect(Buffer.byteLength(`l:y:${token}`)).toBeLessThanOrEqual(64);
    expect(h.queued).toEqual([]);
    await tapLink(h, 4242, `l:y:${token}`);
    expect((await findIdentity(h.env.DB, 'telegram', '4242'))?.userId).toBe(bo.id);
    expect(texts(h).at(-1)).toEqual(['4242', 'You are connected to Fitwell.']);
    expect(h.queued).toHaveLength(1);
    expect(h.queued[0]!.userId).toBe(bo.id);
    expect(JSON.stringify(h.queued[0]!.item)).toContain('I just connected this chat');
  });

  it('does not connect a chat to someone else\'s account just because its link was opened (the link is not proof of owning the account)', async () => {
    const h = await harness();
    const attacker = await signedInUser(h.env, 'attacker@example.com');
    const token = await createLinkToken(h.env.DB, attacker.id, 'telegram');
    // A victim opens the attacker's link and presses Start: nothing is linked, and they are shown whose account it is.
    await h.post(h.msg(`/start ${token}`, 6666));
    expect(await findIdentity(h.env.DB, 'telegram', '6666')).toBeNull();
    expect(JSON.stringify(h.tg.calls)).toContain('a*******@example.com');
    // A No leaves it unlinked, and the same link still works for whoever really owns it.
    await tapLink(h, 6666, 'l:n');
    expect(await findIdentity(h.env.DB, 'telegram', '6666')).toBeNull();
    expect(texts(h).at(-1)![1]).toContain('not connected');
    await tapLink(h, 7777, `l:y:${token}`);
    expect((await findIdentity(h.env.DB, 'telegram', '7777'))?.userId).toBe(attacker.id);
  });

  it('works once: a used, unknown or expired code says so, at the question and at the Yes', async () => {
    const h = await harness();
    const bo = await signedInUser(h.env, 'bo@example.com');
    const token = await createLinkToken(h.env.DB, bo.id, 'telegram');
    await h.post(h.msg(`/start ${token}`, 4242));
    await tapLink(h, 4242, `l:y:${token}`);
    await h.post(h.msg(`/start ${token}`, 5555));
    await tapLink(h, 5555, `l:y:${token}`);
    await h.post(h.msg('/start nonsense', 6666));
    expect(await findIdentity(h.env.DB, 'telegram', '5555')).toBeNull();
    const expired = texts(h).filter((t) => String(t[1]).includes('expired or was already used'));
    expect(expired.map((t) => t[0])).toEqual(['5555', '5555', '6666']);
  });

  it('says when a chat that is connected to someone else would be moved', async () => {
    const h = await harness();
    const bo = await signedInUser(h.env, 'bo@example.com');
    const token = await createLinkToken(h.env.DB, bo.id, 'telegram');
    await h.post(h.msg(`/start ${token}`, 1001));
    expect(h.tg.calls.find((c) => c.method === 'sendMessage')!.body.text).toContain('connected to a***@example.com now, and Yes moves it');
    expect((await findIdentity(h.env.DB, 'telegram', '1001'))?.userId).toBe(h.ana.id);
  });

  it('ignores a Yes from a group chat or with no matching code', async () => {
    const h = await harness();
    const bo = await signedInUser(h.env, 'bo@example.com');
    const token = await createLinkToken(h.env.DB, bo.id, 'telegram');
    await h.post({ callback_query: { id: 'x', from: { id: 4242 }, data: `l:y:${token}`, message: { message_id: 9, chat: { id: -9, type: 'group' } } } });
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
  });

  it('moves a person to a new Telegram account after Yes, and tells the old chat', async () => {
    const h = await harness();
    const token = await createLinkToken(h.env.DB, h.ana.id, 'telegram');
    await h.post(h.msg(`/start ${token}`, 7777));
    await tapLink(h, 7777, `l:y:${token}`);
    expect((await identitiesOf(h.env.DB, h.ana.id)).map((i) => i.externalId)).toEqual(['7777']);
    expect(texts(h)).toContainEqual(['1001', expect.stringContaining('no longer connected')]);
  });
});

describe('linking from Telegram with an emailed code', () => {
  it('asks for the email, mails a code, and links when it is typed back', async () => {
    const h = await harness();
    const bo = await signedInUser(h.env, 'bo@example.com');
    await h.post(h.msg('/start', 4242));
    await h.post(h.msg('Bo@Example.com', 4242));
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0]!.to).toBe('bo@example.com');
    await h.post(h.msg(codeIn(h.mails[0]!), 4242));
    expect(texts(h).map((t) => t[1])).toEqual([expect.stringContaining('Which email'), expect.stringContaining('emailed it a 6-digit code'), 'You are connected to Fitwell.']);
    expect((await findIdentity(h.env.DB, 'telegram', '4242'))?.userId).toBe(bo.id);
    expect(h.queued.map((q) => q.userId)).toEqual([bo.id]);
    // The attempt is gone: the next plain message is the coach's, not a code.
    await h.post(h.msg('123456', 4242));
    expect(h.queued).toHaveLength(2);
  });

  it('gives the same answer, and sends nothing, for an address that is not a Fitwell account', async () => {
    const h = await harness();
    await signedInUser(h.env, 'real@example.com');
    const answers: unknown[] = [];
    for (const email of ['nobody@example.com', 'real@example.com']) {
      await h.post(h.msg('/start', 4242));
      await h.post(h.msg(email, 4242));
      answers.push(texts(h).at(-1));
      await h.post(h.msg('/cancel', 4242));
    }
    // The chat cannot tell the two apart; only the inbox of the real one gets anything.
    expect(answers[0]).toEqual(answers[1]);
    expect(h.mails.map((m) => m.to)).toEqual(['real@example.com']);
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
  });

  it('refuses a wrong code, five times at most, and then starts over', async () => {
    const h = await harness();
    await signedInUser(h.env, 'bo@example.com');
    await h.post(h.msg('/start', 4242));
    await h.post(h.msg('bo@example.com', 4242));
    const right = codeIn(h.mails[0]!);
    const wrong = right === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await h.post(h.msg(wrong, 4242));
    expect(texts(h).slice(2).map((t) => t[1])).toEqual(['That code is not right. 4 tries left.', 'That code is not right. 3 tries left.', 'That code is not right. 2 tries left.', 'That code is not right. 1 try left.', expect.stringContaining('Too many wrong codes')]);
    // Even the right code is useless now.
    await h.post(h.msg(right, 4242));
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
  });

  it('does not take a malformed email as an attempt, and /cancel ends it', async () => {
    const h = await harness();
    await h.post(h.msg('/start', 4242));
    await h.post(h.msg('not an email', 4242));
    await h.post(h.msg('/cancel', 4242));
    await h.post(h.msg('bo@example.com', 4242));
    expect(texts(h).map((t) => t[1])).toEqual([expect.stringContaining('Which email'), expect.stringContaining('does not look like an email'), 'Cancelled.', NOT_CONNECTED]);
    expect(h.mails).toEqual([]);
  });

  it('limits the codes sent to one address, so nobody can fill an inbox', async () => {
    const h = await harness();
    await signedInUser(h.env, 'bo@example.com');
    for (const id of [4001, 4002, 4003, 4004]) {
      await h.post(h.msg('/start', id));
      await h.post(h.msg('bo@example.com', id));
    }
    expect(h.mails).toHaveLength(3);
    expect(texts(h).at(-1)![1]).toContain('too many codes');
  });
});

describe('commands of a linked person', () => {
  it('/stop turns reminders off for this chat and /resume back on', async () => {
    const h = await harness();
    await h.post(h.msg('/stop'));
    expect((await findIdentity(h.env.DB, 'telegram', '1001'))?.notify).toBe(false);
    await h.post(h.msg('/resume'));
    expect((await findIdentity(h.env.DB, 'telegram', '1001'))?.notify).toBe(true);
    expect(h.queued).toEqual([]);
  });

  it('/unlink asks first; Disconnect removes the link and the conversation, Keep leaves it', async () => {
    const h = await harness();
    await h.post(h.msg('/unlink'));
    const ask = h.tg.calls.find((c) => c.method === 'sendMessage')!;
    expect(ask.body.reply_markup).toEqual({ inline_keyboard: [[{ text: 'Disconnect', callback_data: 'u:y' }, { text: 'Keep', callback_data: 'u:n' }]] });
    expect(await findIdentity(h.env.DB, 'telegram', '1001')).not.toBeNull();
    const tap = (data: string) => h.post({ callback_query: { id: 'x', from: { id: 1001 }, data, message: { message_id: 9, chat: { id: 1001, type: 'private' } } } });
    await tap('u:n');
    expect(await findIdentity(h.env.DB, 'telegram', '1001')).not.toBeNull();
    expect(h.forgotten).toEqual([]);
    await tap('u:y');
    expect(await findIdentity(h.env.DB, 'telegram', '1001')).toBeNull();
    expect(h.forgotten).toEqual([h.ana.id]);
  });

  it('keeps the conversation when another chat app is still linked', async () => {
    const h = await harness();
    await linkIdentity(h.env.DB, h.ana.id, 'whatsapp', '+4512345678', null);
    await h.post({ callback_query: { id: 'x', from: { id: 1001 }, data: 'u:y', message: { message_id: 9, chat: { id: 1001, type: 'private' } } } });
    expect(h.forgotten).toEqual([]);
  });

  it('a stranger cannot use the buttons of /unlink', async () => {
    const h = await harness();
    await h.post({ callback_query: { id: 'x', from: { id: 9999 }, data: 'u:y', message: { message_id: 9, chat: { id: 9999, type: 'private' } } } });
    expect(await findIdentity(h.env.DB, 'telegram', '1001')).not.toBeNull();
  });
});

describe('connect_chat_app', () => {
  it('gives a one-time Telegram link, and says when a chat is already connected', async () => {
    const { env } = createTestEnv();
    const ana = await signedInUser(env, 'ana@example.com');
    const { connectAs, call } = await import('./support/mcp');
    const client = await connectAs(env, ana, undefined, { telegramBot: 'fitwell_coach_bot' });
    const first = await call(client, 'connect_chat_app', { channel: 'telegram' });
    expect(first.isError).toBe(false);
    const url = first.data.url as string;
    expect(url).toMatch(/^https:\/\/t\.me\/fitwell_coach_bot\?start=[A-Za-z0-9_-]{43}$/);
    expect(first.data).toMatchObject({ channel: 'telegram', expiresInMinutes: 15, alreadyConnected: false });
    expect(await consumeLinkToken(env.DB, 'telegram', url.split('start=')[1]!)).toBe(ana.id);
    await linkIdentity(env.DB, ana.id, 'telegram', '1001', null);
    expect((await call(client, 'connect_chat_app', { channel: 'telegram' })).data.alreadyConnected).toBe(true);
  });

  it('is not offered at all when the server has no bot', async () => {
    const { env } = createTestEnv();
    const { connectAs, signedInUser: signIn } = await import('./support/mcp');
    const client = await connectAs(env, await signIn(env, 'ana@example.com'));
    expect((await client.listTools()).tools.map((t) => t.name)).not.toContain('connect_chat_app');
  });
});

describe('linking for someone who never signed in through Claude', () => {
  const start = async (h: Awaited<ReturnType<typeof harness>>, email: string, id = 4242) => {
    await h.post(h.msg('/start', id));
    await h.post(h.msg(email, id));
    return codeIn(h.mails.at(-1)!);
  };

  it('is sent a code like anyone invited, and after it is asked to accept the terms and the privacy notice, before anything is connected', async () => {
    const h = await harness();
    const friend = await inviteUser(h.env.DB, 'friend@example.com');
    expect(friend.status).toBe('invited');
    await h.post(h.msg(await start(h, 'friend@example.com'), 4242));
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
    const ask = texts(h).at(-1)![1] as string;
    expect(ask).toContain('https://mcp.fitwell.test/terms');
    expect(ask).toContain('https://mcp.fitwell.test/privacy');
    expect(ask).toContain('outside the EU');
    expect(ask).toContain('AGREE');
    expect(h.queued).toEqual([]);
  });

  it('is connected, active and recorded as having consented, once they reply AGREE', async () => {
    const h = await harness();
    const friend = await inviteUser(h.env.DB, 'friend@example.com');
    await h.post(h.msg(await start(h, 'friend@example.com'), 4242));
    await h.post(h.msg('agree', 4242));
    expect((await findIdentity(h.env.DB, 'telegram', '4242'))?.userId).toBe(friend.id);
    const row = await h.env.DB.prepare('SELECT status, consented_at FROM users WHERE id = ?').bind(friend.id).first<{ status: string; consented_at: number | null }>();
    expect(row!.status).toBe('active');
    expect(row!.consented_at).not.toBeNull();
    expect(await h.env.DB.prepare('SELECT COUNT(*) AS n FROM profiles WHERE user_id = ?').bind(friend.id).first<number>('n')).toBe(1);
    expect(texts(h).at(-1)).toEqual(['4242', 'You are connected to Fitwell.']);
    expect(JSON.stringify(h.queued[0]!.item)).toContain('I just connected this chat');
  });

  it('is not connected by anything but AGREE, and /cancel leaves them as they were', async () => {
    const h = await harness();
    const friend = await inviteUser(h.env.DB, 'friend@example.com');
    await h.post(h.msg(await start(h, 'friend@example.com'), 4242));
    await h.post(h.msg('sure, whatever', 4242));
    expect(texts(h).at(-1)![1]).toContain('reply AGREE');
    await h.post(h.msg('/cancel', 4242));
    await h.post(h.msg('agree', 4242));
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
    expect((await h.env.DB.prepare('SELECT status, consented_at FROM users WHERE id = ?').bind(friend.id).first<{ status: string; consented_at: number | null }>())).toEqual({ status: 'invited', consented_at: null });
  });

  it('needs the code first: AGREE does not skip it', async () => {
    const h = await harness();
    await inviteUser(h.env.DB, 'friend@example.com');
    await h.post(h.msg('/start', 4242));
    await h.post(h.msg('friend@example.com', 4242));
    await h.post(h.msg('agree', 4242));
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
  });

  it('cannot be reached by a chat that did not receive the consent step: it belongs to the one that gave the code', async () => {
    const h = await harness();
    await inviteUser(h.env.DB, 'friend@example.com');
    await h.post(h.msg(await start(h, 'friend@example.com'), 4242));
    // Another Telegram account says AGREE: it has no attempt of its own.
    await h.post(h.msg('agree', 5555));
    expect(await findIdentity(h.env.DB, 'telegram', '5555')).toBeNull();
  });

  it('forgets the question after a while', async () => {
    const h = await harness();
    await inviteUser(h.env.DB, 'friend@example.com');
    await h.post(h.msg(await start(h, 'friend@example.com'), 4242));
    await h.env.DB.prepare('UPDATE link_attempts SET expires_at = 1').run();
    await h.post(h.msg('agree', 4242));
    expect(await findIdentity(h.env.DB, 'telegram', '4242')).toBeNull();
  });
});

describe('on the Workers runtime', () => {
  it('calls the global fetch the way the runtime requires: not as a method of the client, which it refuses ("Illegal invocation")', async () => {
    const received: unknown[] = [];
    // What workerd does: the function must be called without an object as its receiver.
    vi.stubGlobal('fetch', function (this: unknown) {
      received.push(this);
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation: function called with incorrect `this` reference');
      return Promise.resolve(new Response(JSON.stringify({ ok: true, result: { id: 1, username: 'fitwell_bot' } })));
    });
    try {
      const api = new TelegramApi('123:ABC');
      expect(await api.getMe()).toEqual({ id: 1, username: 'fitwell_bot' });
      expect(received).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says in the log when an answer could not be sent, since nobody else can see it', async () => {
    const h = await harness();
    h.deps.api = fakeTelegram({ sendMessage: { code: 403, description: 'Forbidden: bot was blocked by the user' } }).api;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await h.post(h.msg('/privacy'));
    expect(errors.mock.calls.map((c) => c.join(' '))).toEqual([expect.stringContaining('telegram sendMessage failed: Telegram sendMessage failed (403): Forbidden: bot was blocked by the user')]);
    // Nothing of the bot's token is in what is logged.
    expect(JSON.stringify(errors.mock.calls)).not.toContain('TOKEN');
    errors.mockRestore();
  });
});

