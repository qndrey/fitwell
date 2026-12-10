import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { TelegramApi, TelegramError } from '../src/channels/telegram/api';
import { telegramSender } from '../src/channels/telegram';
import { escapeHtml, MAX_TEXT, renderReply, splitHtml, toHtml } from '../src/channels/telegram/render';
import { handleTelegram, HELP, NOT_A_MEMBER, TEXT_ONLY, TODAY, type TelegramDeps } from '../src/channels/telegram/webhook';
import type { Inbound } from '../src/coach/conversation';
import { linkIdentity } from '../src/data/channels';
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
  const background: Promise<unknown>[] = [];
  let n = 100;
  const deps: TelegramDeps = { db: env.DB, secret: SECRET, api: tg.api, enqueue: async (userId, item) => void queued.push({ userId, item }), waitUntil: (p) => void background.push(p), now: () => 1_700_000_000_000 };
  const post = async (update: object, headers: Record<string, string> = { 'X-Telegram-Bot-Api-Secret-Token': SECRET }) => {
    const res = await handleTelegram(new Request('https://mcp.fitwell.test/channels/telegram', { method: 'POST', headers, body: JSON.stringify({ update_id: ++n, ...update }) }), deps);
    await Promise.all(background.splice(0));
    return res;
  };
  const msg = (text: string | undefined, from = 1001, extra: object = {}) => ({ message: { message_id: 5, from: { id: from, first_name: 'X' }, chat: { id: from, type: 'private' }, ...(text !== undefined ? { text } : {}), ...extra } });
  return { env, ana, tg, queued, post, msg, deps };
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

  it('answers a stranger with the fixed text, no model call, and only once an hour', async () => {
    const h = await harness();
    await h.post(h.msg('hello', 9999));
    await h.post(h.msg('hello again', 9999));
    await h.post(h.msg('anyone?', 9999));
    expect(h.queued).toEqual([]);
    expect(h.tg.calls).toEqual([{ method: 'sendMessage', body: { chat_id: '9999', text: NOT_A_MEMBER, link_preview_options: { is_disabled: true } } }]);
  });

  it('ignores groups, bots and updates it does not know', async () => {
    const h = await harness();
    await h.post({ message: { message_id: 1, from: { id: 1001 }, chat: { id: -5, type: 'group' }, text: 'hi' } });
    await h.post({ message: { message_id: 1, from: { id: 1001, is_bot: true }, chat: { id: 1001, type: 'private' }, text: 'hi' } });
    await h.post({ edited_message: { message_id: 1 } });
    expect(h.queued).toEqual([]);
    expect(h.tg.calls).toEqual([]);
  });

  it('answers /help and /start itself, and turns /today into a question for the coach', async () => {
    const h = await harness();
    await h.post(h.msg('/help'));
    await h.post(h.msg('/start'));
    await h.post(h.msg('/today@fitwell_bot'));
    expect(h.tg.calls.map((c) => c.body.text)).toEqual([HELP, HELP]);
    expect(h.queued.map((q) => (q.item as { blocks: { text: string }[] }).blocks[0]!.text)).toEqual([TODAY]);
  });

  it('says it reads only text for now when sent a photo', async () => {
    const h = await harness();
    await h.post(h.msg(undefined, 1001, { photo: [{ file_id: 'x' }] }));
    expect(h.tg.calls[0]!.body.text).toBe(TEXT_ONLY);
    expect(h.queued).toEqual([]);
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
