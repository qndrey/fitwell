// Own API keys in Telegram (T9a): a key pasted into the chat is deleted and never read, /key gives the page where one is added, and the coach is there for
// a person with a working key of their own even when the server has no AI of its own. The notice and the consent say what a key means.
import { describe, expect, it } from 'vitest';
import { TelegramApi } from '../src/channels/telegram/api';
import { handleTelegram, KEY_REMOVED, KEYS_OFF, NO_AI_REPLY, NO_AI_REPLY_KEYS, NO_KEY, type TelegramDeps } from '../src/channels/telegram/webhook';
import { consentAsk } from '../src/channels/linking';
import { privacyBody, termsBody } from '../src/auth/pages';
import type { Inbound } from '../src/coach/conversation';
import { createKeyToken, hasWorkingKey, keyInfo, keyLink, markKeyError, peekKeyToken, removeKey, saveKey } from '../src/coach/keys';
import { linkIdentity } from '../src/data/channels';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

const SECRET = btoa(String.fromCharCode(...Array.from({ length: 32 }, (_, i) => i * 7 + 3)));
const HOOK = 'hook-secret-hook-secret-1234';
const KEY = 'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';
const OPENAI = 'sk-proj-' + 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH';

async function harness(opts: { ai?: boolean; keysOn?: boolean } = {}) {
  const { env } = createTestEnv();
  const ana = await signedInUser(env, 'ana@example.com');
  const bo = await signedInUser(env, 'bo@example.com');
  await linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
  await linkIdentity(env.DB, bo.id, 'telegram', '1002', 'Bo');
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const doFetch = (async (url: string, init: { body: string }) => {
    const method = url.split('/').pop()!;
    calls.push({ method, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ ok: true, result: method === 'sendMessage' ? { message_id: 7 } : true }));
  }) as unknown as typeof fetch;
  const queued: { userId: string; item: Inbound }[] = [];
  const background: Promise<unknown>[] = [];
  let n = 100;
  const deps: TelegramDeps = {
    db: env.DB,
    secret: HOOK,
    api: new TelegramApi('TOKEN', doFetch),
    mailer: { send: async () => {} },
    ai: opts.ai ?? false,
    publicUrl: 'https://mcp.fitwell.test',
    enqueue: async (userId, item) => void queued.push({ userId, item }),
    forget: async () => {},
    waitUntil: (p) => void background.push(p),
    now: () => 1_700_000_000_000,
    ...(opts.keysOn === false
      ? {}
      : {
          keys: {
            link: async (userId: string) => keyLink('https://mcp.fitwell.test', await createKeyToken(env.DB, userId)),
            info: (userId: string) => keyInfo(env.DB, userId),
            remove: (userId: string) => removeKey(env.DB, userId),
            has: (userId: string) => hasWorkingKey(env.DB, SECRET, userId),
          },
        }),
  };
  const post = async (update: object) => {
    const res = await handleTelegram(new Request('https://mcp.fitwell.test/channels/telegram', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': HOOK }, body: JSON.stringify({ update_id: ++n, ...update }) }), deps);
    await Promise.all(background.splice(0));
    return res;
  };
  const msg = (text: string | undefined, from = 1001, extra: object = {}) => ({ message: { message_id: 5, from: { id: from, first_name: 'X' }, chat: { id: from, type: 'private' }, ...(text !== undefined ? { text } : {}), ...extra } });
  const sent = () => calls.filter((c) => c.method === 'sendMessage').map((c) => ({ to: c.body.chat_id, text: c.body.text as string }));
  return { env, ana, bo, calls, queued, post, msg, sent };
}

describe('a key pasted into the chat', () => {
  it('is deleted, never reaches the coach, and the person is told to revoke it and given the page to add it safely', async () => {
    const h = await harness({ ai: true });
    await h.post(h.msg(`here you go ${KEY}`));
    expect(h.calls.filter((c) => c.method === 'deleteMessage').map((c) => c.body)).toEqual([{ chat_id: '1001', message_id: 5 }]);
    expect(h.queued).toEqual([]);
    const [reply] = h.sent();
    expect(reply!.to).toBe('1001');
    expect(reply!.text).toContain('Anthropic API key');
    expect(reply!.text).toContain('revoke it in your Anthropic console');
    expect(reply!.text).toMatch(/https:\/\/mcp\.fitwell\.test\/settings\/key\?t=[A-Za-z0-9_-]{43}/);
    // Nothing the bot sends repeats the key.
    expect(JSON.stringify(h.calls)).not.toContain('abcdefghijkl');
  });

  it('is the same for a key in a photo caption, and for a person nobody knows (who gets no link)', async () => {
    const h = await harness({ ai: true });
    await h.post(h.msg(undefined, 1001, { caption: KEY, photo: [{ file_id: 'p1', file_size: 1000 }] }));
    expect(h.queued).toEqual([]);
    expect(h.calls.filter((c) => c.method === 'deleteMessage')).toHaveLength(1);
    await h.post(h.msg(KEY, 9999));
    expect(h.calls.filter((c) => c.method === 'deleteMessage')).toHaveLength(2);
    const stranger = h.sent().find((s) => s.to === '9999')!;
    expect(stranger.text).toContain('revoke it');
    expect(stranger.text).not.toContain('/settings/key');
    expect(h.queued).toEqual([]);
  });

  it('is caught even in the middle of a command, before anything is linked or run', async () => {
    const h = await harness({ ai: true });
    await h.post(h.msg(`/start ${KEY}`, 9999));
    await h.post(h.msg(`/unlink ${KEY}`));
    expect(h.calls.filter((c) => c.method === 'deleteMessage')).toHaveLength(2);
    expect(h.sent().every((s) => s.text.includes('revoke'))).toBe(true);
  });

  it('says to revoke a key of another provider, and does not offer to use it', async () => {
    const h = await harness({ ai: true });
    await h.post(h.msg(OPENAI));
    const [reply] = h.sent();
    expect(reply!.text).toContain('OpenAI API key');
    expect(reply!.text).toContain('revoke it in your OpenAI console');
    expect(reply!.text).not.toContain('/settings/key');
    expect(h.calls.filter((c) => c.method === 'deleteMessage')).toHaveLength(1);
  });

  it('still warns, with no link, on a server that cannot hold keys', async () => {
    const h = await harness({ ai: true, keysOn: false });
    await h.post(h.msg(KEY));
    expect(h.sent()[0]!.text).toContain('revoke it');
    expect(h.sent()[0]!.text).not.toContain('/settings/key');
    expect(h.queued).toEqual([]);
  });

  it('does not touch an ordinary message', async () => {
    const h = await harness({ ai: true });
    await h.post(h.msg('had 2 eggs and sk-learn is a library I use'));
    expect(h.calls.filter((c) => c.method === 'deleteMessage')).toEqual([]);
    expect(h.queued).toHaveLength(1);
  });
});

describe('/key', () => {
  it('gives a link to the page, good once, for the person who asked', async () => {
    const h = await harness();
    await h.post(h.msg('/key'));
    const text = h.sent()[0]!.text;
    expect(text).toContain('You can use your own Anthropic API key');
    const token = /\?t=([A-Za-z0-9_-]{43})/.exec(text)![1]!;
    expect(await peekKeyToken(h.env.DB, token)).toBe(h.ana.id);
    expect(h.queued).toEqual([]);
  });

  it('says what state a saved key is in, with only its last four characters', async () => {
    const h = await harness();
    await saveKey(h.env.DB, SECRET, h.ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await h.post(h.msg('/key'));
    expect(h.sent()[0]!.text).toContain('Your own Anthropic key (…WXYZ) is on, with no daily limit');
    expect(h.sent()[0]!.text).not.toContain('abcdefghijkl');
    await markKeyError(h.env.DB, h.ana.id, 'no_credit');
    await h.post(h.msg('/key'));
    expect(h.sent()[1]!.text).toContain('stopped working (no credit left)');
    await markKeyError(h.env.DB, h.ana.id, 'bad_key');
    await h.post(h.msg('/key'));
    expect(h.sent()[2]!.text).toContain('not accepted any more');
  });

  it('removes the key on /key remove, and says when there is none', async () => {
    const h = await harness();
    await saveKey(h.env.DB, SECRET, h.ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await h.post(h.msg('/key remove'));
    expect(h.sent()[0]!.text).toBe(KEY_REMOVED);
    expect(await keyInfo(h.env.DB, h.ana.id)).toBeNull();
    await h.post(h.msg('/key remove'));
    expect(h.sent()[1]!.text).toBe(NO_KEY);
  });

  it('does not touch anyone else\'s key', async () => {
    const h = await harness();
    await saveKey(h.env.DB, SECRET, h.bo.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await h.post(h.msg('/key remove'));
    expect(await keyInfo(h.env.DB, h.bo.id)).not.toBeNull();
  });

  it('says plainly that it is not set up, on a server without KEY_ENCRYPTION_KEY', async () => {
    const h = await harness({ keysOn: false });
    await h.post(h.msg('/key'));
    expect(h.sent()[0]!.text).toBe(KEYS_OFF);
  });

  it('is for people who are connected: a stranger gets the usual fixed text and no link', async () => {
    const h = await harness();
    await h.post(h.msg('/key', 9999));
    expect(h.sent()[0]!.text).not.toContain('/settings/key');
  });
});

describe('who has the coach when the server has no AI of its own', () => {
  it('hands a person with a working key their text, and tells a person without one what the bot does and how to add a key', async () => {
    const h = await harness({ ai: false });
    await saveKey(h.env.DB, SECRET, h.ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await h.post(h.msg('had 300 g of rice'));
    expect(h.queued.map((q) => q.userId)).toEqual([h.ana.id]);
    await h.post(h.msg('had 300 g of rice', 1002));
    expect(h.queued).toHaveLength(1);
    expect(h.sent().pop()).toEqual({ to: '1002', text: NO_AI_REPLY_KEYS });
    expect(NO_AI_REPLY_KEYS).toContain('/key');
    expect(NO_AI_REPLY_KEYS.startsWith(NO_AI_REPLY)).toBe(true);
  });

  it('reads their photos and voice notes too, and takes their yes or no to a question', async () => {
    const h = await harness({ ai: false });
    await saveKey(h.env.DB, SECRET, h.ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await h.post(h.msg(undefined, 1001, { photo: [{ file_id: 'p1', file_size: 1000 }] }));
    expect(h.queued).toHaveLength(1);
    await h.post({ callback_query: { id: 'cb1', from: { id: 1001 }, data: 'c:y:toolu_1', message: { message_id: 9, chat: { id: 1001, type: 'private' } } } });
    expect(h.queued).toHaveLength(2);
    // Someone without a key has no coach to answer.
    await h.post(h.msg(undefined, 1002, { photo: [{ file_id: 'p2', file_size: 1000 }] }));
    await h.post({ callback_query: { id: 'cb2', from: { id: 1002 }, data: 'c:y:toolu_2', message: { message_id: 9, chat: { id: 1002, type: 'private' } } } });
    expect(h.queued).toHaveLength(2);
  });

  it('goes back to the fixed reply for someone whose key stopped working', async () => {
    const h = await harness({ ai: false });
    await saveKey(h.env.DB, SECRET, h.ana.id, { provider: 'anthropic', apiKey: KEY, model: 'auto' });
    await markKeyError(h.env.DB, h.ana.id, 'bad_key');
    await h.post(h.msg('had rice'));
    expect(h.queued).toEqual([]);
    expect(h.sent()[0]!.text).toBe(NO_AI_REPLY_KEYS);
  });

  it('keeps the old fixed reply on a server that cannot hold keys', async () => {
    const h = await harness({ ai: false, keysOn: false });
    await h.post(h.msg('had rice'));
    expect(h.sent()[0]!.text).toBe(NO_AI_REPLY);
  });

  it('with the AI on for everyone, nothing changes for people without a key', async () => {
    const h = await harness({ ai: true });
    await h.post(h.msg('had rice', 1002));
    expect(h.queued.map((q) => q.userId)).toEqual([h.bo.id]);
  });
});

describe('what the notice and the consent say about a key', () => {
  const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('adds a paragraph about it, and makes the bot-only text true for people with a key, only where keys are possible', () => {
    const without = plain(privacyBody('hello@fitwell.test', false));
    expect(without).toContain('Nothing you write to the bot is sent to an AI model');
    expect(without).not.toContain('Your own API key');
    const withKeys = plain(privacyBody('hello@fitwell.test', false, true));
    expect(withKeys).toContain('Your own API key');
    expect(withKeys).toContain('sent to Anthropic, which processes them outside the EU');
    expect(withKeys).toContain('encrypted');
    expect(withKeys).toContain('/key remove');
    expect(withKeys).toContain('Unless you add your own API key');
    expect(withKeys).not.toContain('Nothing you write to the bot is sent to an AI model');
    expect(withKeys).toContain('Without your own API key the bot does not read free text');
    expect(withKeys).toContain('Without your own API key the bot keeps no conversation');
    // With a server AI as well, the paragraph is simply added.
    const both = plain(privacyBody('hello@fitwell.test', true, true));
    expect(both).toContain('Your own API key');
    expect(both).toContain('sent to Anthropic');
  });

  it('says in the terms that with a key the chat is an AI that can be wrong, which Anthropic bills for', () => {
    expect(plain(termsBody('hello@fitwell.test', false))).toContain('it is not an AI.');
    const t = plain(termsBody('hello@fitwell.test', false, true));
    expect(t).toContain('unless you add your own Anthropic API key (/key)');
    expect(t).toContain('Anthropic bills you');
  });

  it('says in the consent that an AI comes only with a key of their own', () => {
    expect(consentAsk('https://x', false)).toContain('nothing you write here goes to one.');
    const c = consentAsk('https://x', false, true);
    expect(c).toContain('unless you add your own API key later (/key)');
    expect(c).toContain('Anthropic, on your own account');
    expect(consentAsk('https://x', true, true)).toContain('I am an AI');
  });
});
