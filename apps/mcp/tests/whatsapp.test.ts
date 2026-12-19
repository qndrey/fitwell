// The WhatsApp connector (W2), against a fake Meta: the handshake and the signature, what comes in (text, buttons, photos, voice), who may do what,
// linking by phone number with an emailed code, the 24-hour window, and what goes out (text, Yes/No buttons). No network.
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Mail } from '../src/auth/mailer';
import { canTextFirst } from '../src/channels/registry';
import { whatsappSender } from '../src/channels/whatsapp';
import { WhatsAppApi, WhatsAppError } from '../src/channels/whatsapp/api';
import { resolveWhatsAppMedia } from '../src/channels/whatsapp/media';
import { CONFIRM_QUESTION, MAX_TEXT, renderReply, splitText, toWhatsApp } from '../src/channels/whatsapp/render';
import { verifyViewLink } from '../src/app/viewLink';
import { asCommand, CONNECTED_NO_AI, handleWhatsApp, HELP_NO_AI, keyPastedHere, NO_VIEWS, type WhatsAppDeps } from '../src/channels/whatsapp/webhook';
import { MediaError } from '../src/channels/types';
import { NO_AI_REPLY, NO_AI_REPLY_KEYS, NOT_CONNECTED, STOPPED } from '../src/channels/telegram/webhook';
import type { Inbound } from '../src/coach/conversation';
import { MAX_PHOTO_BYTES } from '../src/channels/telegram/media';
import { privacyBody } from '../src/auth/pages';
import { findIdentity, linkIdentity } from '../src/data/channels';
import worker from '../src/index';
import { createTestEnv, ctx } from './support/env';
import { signedInUser } from './support/mcp';

const APP_SECRET = 'app-secret-for-tests';
const VERIFY = 'verify-me-please';
const PHONE = '15550001111';
const ANA = '4570001001';
const KEY = 'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';

const sign = (body: string, secret = APP_SECRET) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

/** A Graph API that records every call and answers ok (or an error for a path). */
function fakeMeta(fail?: { code: number; message: string; status?: number }) {
  const calls: { url: string; method: string; auth: string | null; body: Record<string, unknown> }[] = [];
  const doFetch = (async (url: string, init: { method?: string; headers: Record<string, string>; body?: string }) => {
    const headers = new Headers(init.headers);
    calls.push({ url, method: init.method ?? 'GET', auth: headers.get('authorization'), body: init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {} });
    if (fail) return new Response(JSON.stringify({ error: { message: fail.message, code: fail.code } }), { status: fail.status ?? 400, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ messages: [{ id: 'wamid.out' }] }), { headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { api: new WhatsAppApi('TOKEN', PHONE, doFetch), calls };
}

async function harness(opts: { ai?: boolean; keysHave?: boolean; keys?: boolean; links?: boolean } = {}) {
  const { env } = createTestEnv();
  const ana = await signedInUser(env, 'ana@example.com');
  await linkIdentity(env.DB, ana.id, 'whatsapp', ANA, 'Ana', 1_000);
  const meta = fakeMeta();
  const queued: { userId: string; item: Inbound }[] = [];
  const mails: Mail[] = [];
  const forgotten: string[] = [];
  const plainCalls: string[] = [];
  const background: Promise<unknown>[] = [];
  let n = 0;
  const deps: WhatsAppDeps = {
    db: env.DB,
    verifyToken: VERIFY,
    appSecret: APP_SECRET,
    phoneId: PHONE,
    api: meta.api,
    mailer: { send: async (m) => void mails.push(m) },
    ai: opts.ai ?? false,
    ...(opts.keys || opts.keysHave !== undefined
      ? { keys: { link: async () => 'https://mcp.fitwell.test/settings/key?t=T', info: async () => null, remove: async () => true, has: async () => opts.keysHave === true } }
      : {}),
    plain: async (_userId, command) => (
      plainCalls.push(command.kind),
      { text: `PLAIN ${command.kind}`, ...(command.kind === 'view' ? { views: [{ view: command.view }] } : command.kind === 'week' ? { views: [{ view: 'review' as const }] } : {}) }
    ),
    ...(opts.links ? { viewLinks: { publicUrl: 'https://mcp.fitwell.test', secret: APP_SECRET } } : {}),
    publicUrl: 'https://mcp.fitwell.test',
    enqueue: async (userId, item) => void queued.push({ userId, item }),
    forget: async (id) => void forgotten.push(id),
    waitUntil: (p) => void background.push(p),
    now: () => 5_000_000,
  };
  const envelope = (messages: object[], phoneId = PHONE) =>
    JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneId, display_phone_number: '1555' }, contacts: messages.map((m) => ({ wa_id: (m as { from: string }).from, profile: { name: 'Contact' } })), messages } }] }] });
  const deliver = async (messages: object[], o: { signature?: string | null; phoneId?: string } = {}) => {
    const body = envelope(messages, o.phoneId);
    const headers: Record<string, string> = o.signature === null ? {} : { 'X-Hub-Signature-256': o.signature ?? sign(body) };
    const res = await handleWhatsApp(new Request('https://mcp.fitwell.test/channels/whatsapp', { method: 'POST', headers, body }), deps);
    await Promise.all(background.splice(0));
    return res;
  };
  const text = (body: string, from = ANA) => ({ id: `wamid.${++n}`, from, type: 'text', text: { body } });
  const say = (body: string, from = ANA) => deliver([text(body, from)]);
  /** What was sent to people (not the read receipts). */
  const sent = () =>
    meta.calls
      .filter((c) => c.url.endsWith('/messages') && c.body.type)
      .map((c) => ({ to: c.body.to as string, type: c.body.type as string, text: ((c.body.text as { body?: string } | undefined)?.body ?? (c.body.interactive as { body?: { text?: string } } | undefined)?.body?.text) as string, buttons: ((c.body.interactive as { action?: { buttons?: { reply: { id: string; title: string } }[] } } | undefined)?.action?.buttons ?? []).map((b) => b.reply) }));
  const reads = () => meta.calls.filter((c) => c.body.status === 'read');
  return { env, ana, meta, queued, mails, forgotten, plainCalls, deps, deliver, text, say, sent, reads, n: () => n };
}

describe('the handshake', () => {
  it('answers the challenge to Meta when the verify token is right, and refuses otherwise', async () => {
    const h = await harness();
    const get = (q: string) => handleWhatsApp(new Request(`https://mcp.fitwell.test/channels/whatsapp?${q}`), h.deps);
    const ok = await get(`hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1158201444`);
    expect([ok.status, await ok.text()]).toEqual([200, '1158201444']);
    expect((await get('hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1')).status).toBe(403);
    expect((await get(`hub.mode=unsubscribe&hub.verify_token=${VERIFY}&hub.challenge=1`)).status).toBe(403);
    expect((await get('')).status).toBe(403);
    expect((await handleWhatsApp(new Request('https://x', { method: 'PUT' }), h.deps)).status).toBe(405);
  });
});

describe('the signature', () => {
  it('refuses a delivery without one, with a wrong one, or signed with another secret, and handles nothing', async () => {
    const h = await harness();
    expect((await h.deliver([h.text('hi')], { signature: null })).status).toBe(401);
    expect((await h.deliver([h.text('hi')], { signature: 'sha256=00' })).status).toBe(401);
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    expect((await h.deliver([h.text('hi')], { signature: sign(body, 'another-secret') })).status).toBe(401);
    expect(h.queued).toEqual([]);
    expect(h.meta.calls).toEqual([]);
  });

  it('is checked over the exact bytes: a body changed after signing is refused', async () => {
    const h = await harness();
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    const res = await handleWhatsApp(new Request('https://x', { method: 'POST', headers: { 'X-Hub-Signature-256': sign(body) }, body: `${body} ` }), h.deps);
    expect(res.status).toBe(401);
  });

  it('takes only deliveries for its own number, and only messages: statuses and other objects are ignored', async () => {
    const h = await harness();
    expect((await h.deliver([h.text('hello')], { phoneId: 'someone-elses' })).status).toBe(200);
    expect(h.meta.calls).toEqual([]);
    const other = JSON.stringify({ object: 'page', entry: [] });
    expect((await handleWhatsApp(new Request('https://x', { method: 'POST', headers: { 'X-Hub-Signature-256': sign(other) }, body: other }), h.deps)).status).toBe(200);
    const statuses = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: PHONE }, statuses: [{ id: 'x', status: 'delivered' }] } }] }] });
    expect((await handleWhatsApp(new Request('https://x', { method: 'POST', headers: { 'X-Hub-Signature-256': sign(statuses) }, body: statuses }), h.deps)).status).toBe(200);
    expect(h.meta.calls).toEqual([]);
  });

  it('refuses a body that is signed but not JSON', async () => {
    const h = await harness();
    expect((await handleWhatsApp(new Request('https://x', { method: 'POST', headers: { 'X-Hub-Signature-256': sign('not json') }, body: 'not json' }), h.deps)).status).toBe(400);
  });

  it('handles a repeated delivery once', async () => {
    const h = await harness({ ai: true });
    const m = h.text('had rice');
    await h.deliver([m]);
    await h.deliver([m]);
    expect(h.queued).toHaveLength(1);
  });
});

describe('who someone is', () => {
  it('tells someone who is not connected so, every time, and never calls the model', async () => {
    const h = await harness({ ai: true });
    for (const t of ['hello', 'today', 'week', 'help', 'what is my streak?']) await h.say(t, '4570009999');
    await h.deliver([{ id: 'wamid.photo', from: '4570009999', type: 'image', image: { id: 'M1' } }]);
    expect(h.queued).toEqual([]);
    expect(h.sent().map((s) => [s.to, s.text])).toEqual(Array(6).fill(['4570009999', NOT_CONNECTED]));
  });

  it('gives the privacy notice to anyone', async () => {
    const h = await harness();
    await h.say('privacy', '4570009999');
    await h.say('/privacy');
    expect(h.sent().map((s) => s.text)).toEqual(Array(2).fill('Fitwell\'s privacy notice, with what is sent where when you talk to the coach: https://mcp.fitwell.test/privacy'));
  });

  it('hands a connected person\'s text to their conversation, and shows "typing…" while it runs', async () => {
    const h = await harness({ ai: true });
    const m = h.text('had 300 g of rice');
    await h.deliver([m]);
    expect(h.queued).toEqual([{ userId: h.ana.id, item: { kind: 'message', channel: 'whatsapp', externalId: ANA, blocks: [{ type: 'text', text: 'had 300 g of rice' }], receivedAt: 5_000_000 } }]);
    expect(h.reads().map((c) => [c.body.message_id, c.body.typing_indicator])).toEqual([[m.id, { type: 'text' }]]);
    expect(h.sent()).toEqual([]);
  });

  it('opens the 24-hour window with every message: Fitwell may then write first, and not after a day of silence', async () => {
    const h = await harness();
    const before = await findIdentity(h.env.DB, 'whatsapp', ANA);
    expect(canTextFirst(before!, 1_000 + 25 * 3_600_000)).toBe(false);
    await h.say('today');
    const after = await findIdentity(h.env.DB, 'whatsapp', ANA);
    expect(after!.lastInboundAt).toBe(5_000_000);
    expect(canTextFirst(after!, 5_000_000 + 23 * 3_600_000)).toBe(true);
    expect(canTextFirst(after!, 5_000_000 + 25 * 3_600_000)).toBe(false);
  });
});

describe('linking by phone number', () => {
  const codeIn = (m: Mail) => /code for WhatsApp is (\d{6})/.exec(m.text)![1]!;

  it('asks for the email, mails a code, and links the number when it is typed back', async () => {
    const h = await harness();
    const bo = await signedInUser(h.env, 'bo@example.com');
    await h.say('start', '4570004242');
    await h.say('Bo@Example.com', '4570004242');
    expect(h.mails).toHaveLength(1);
    expect(h.mails[0]!.to).toBe('bo@example.com');
    await h.say(codeIn(h.mails[0]!), '4570004242');
    expect((await findIdentity(h.env.DB, 'whatsapp', '4570004242'))?.userId).toBe(bo.id);
    expect(h.sent().map((s) => s.text)).toEqual([expect.stringContaining('Which email'), expect.stringContaining('emailed it a 6-digit code'), 'You are connected to Fitwell.', CONNECTED_NO_AI]);
  });

  it('works with a slash too, and with "connect", and /cancel ends it', async () => {
    const h = await harness();
    await h.say('/start', '4570004242');
    await h.say('cancel', '4570004242');
    await h.say('connect', '4570004242');
    expect(h.sent().map((s) => s.text)).toEqual([expect.stringContaining('Which email'), 'Cancelled.', expect.stringContaining('Which email')]);
  });

  it('gives the same answer, and sends nothing, for an address that is not a Fitwell account', async () => {
    const h = await harness();
    await signedInUser(h.env, 'real@example.com');
    const answers: string[] = [];
    for (const email of ['nobody@example.com', 'real@example.com']) {
      await h.say('start', '4570004242');
      await h.say(email, '4570004242');
      answers.push(h.sent().at(-1)!.text);
      await h.say('cancel', '4570004242');
    }
    expect(answers[0]).toBe(answers[1]);
    expect(h.mails.map((m) => m.to)).toEqual(['real@example.com']);
  });

  it('with the coach on, says hello once connected', async () => {
    const h = await harness({ ai: true });
    const bo = await signedInUser(h.env, 'bo@example.com');
    await h.say('start', '4570004242');
    await h.say('bo@example.com', '4570004242');
    await h.say(codeIn(h.mails[0]!), '4570004242');
    expect(h.queued.map((q) => q.userId)).toEqual([bo.id]);
  });

  it('tells the number that was replaced when the same person connects another', async () => {
    const h = await harness();
    await h.say('start', '4570004242');
    await h.say('ana@example.com', '4570004242');
    await h.say(codeIn(h.mails[0]!), '4570004242');
    const old = h.sent().find((s) => s.to === ANA);
    expect(old?.text).toContain('no longer connected');
    expect(await findIdentity(h.env.DB, 'whatsapp', ANA)).toBeNull();
  });
});

describe('commands, written as words', () => {
  it('counts a message that is exactly a command word, and nothing longer', () => {
    for (const [text, slash] of [['today', '/today'], ['Today.', '/today'], ['/today', '/today'], ['WEEK', '/week'], ['streak', '/streak'], ['water 250', '/water 250'], ['water', '/water'], ['connect', '/start'], ['key remove', '/key remove'], ['/week@bot', '/week@bot']] as const) expect(asCommand(text), text).toBe(slash);
    for (const text of ['today was great', 'i did a long workout today', 'what is the weather', 'water 250 and a coffee', '', 'stop it please']) expect(asCommand(text), text).toBeNull();
  });

  it('answers today, week and the water by code, with no model and no typing', async () => {
    const h = await harness({ ai: true });
    for (const t of ['today', 'week', 'streak', 'water 250', 'same as yesterday']) await h.say(t);
    expect(h.plainCalls).toEqual(['today', 'week', 'streak', 'water', 'again']);
    expect(h.sent().map((s) => s.text)).toEqual(['PLAIN today', 'PLAIN week', 'PLAIN streak', 'PLAIN water', 'PLAIN again']);
    expect(h.queued).toEqual([]);
    expect(h.reads()).toEqual([]);
  });

  it('says where the views open, instead of offering them: there is no Mini App in WhatsApp', async () => {
    const h = await harness();
    for (const t of ['dashboard', 'mealplan', 'workout']) await h.say(t);
    expect(h.sent().map((s) => s.text)).toEqual([NO_VIEWS, NO_VIEWS, NO_VIEWS]);
    expect(h.plainCalls).toEqual([]);
  });

  it('sends a button that opens the view, with a pass for this number, once links are set up', async () => {
    const h = await harness({ links: true });
    await h.say('dashboard');
    expect(h.sent().map((s) => s.type)).toEqual(['text', 'interactive']);
    const link = h.meta.calls.find((c) => c.body.type === 'interactive')!.body.interactive as { type: string; action: { name: string; parameters: { display_text: string; url: string } } };
    expect([link.type, link.action.name, link.action.parameters.display_text]).toEqual(['cta_url', 'cta_url', 'Open']);
    const url = new URL(link.action.parameters.url);
    expect(url.origin + url.pathname + url.search).toBe('https://mcp.fitwell.test/app/view?v=dashboard');
    expect(await verifyViewLink(url.hash.replace('#link=', ''), APP_SECRET)).toEqual({ channel: 'whatsapp', externalId: ANA });
  });

  it('puts the button of /week under its text, and none under a command that has no view', async () => {
    const h = await harness({ links: true });
    await h.say('week');
    await h.say('today');
    expect(h.sent().map((s) => `${s.type}:${s.text}`)).toEqual(['text:PLAIN week', 'interactive:Weekly review', 'text:PLAIN today']);
  });

  it('pauses and resumes reminders', async () => {
    const h = await harness();
    await h.say('stop');
    expect((await findIdentity(h.env.DB, 'whatsapp', ANA))?.notify).toBe(false);
    await h.say('resume');
    expect((await findIdentity(h.env.DB, 'whatsapp', ANA))?.notify).toBe(true);
    expect(h.sent()[0]!.text).toBe(STOPPED);
  });

  it('asks before disconnecting, with two buttons, and does it only on Disconnect', async () => {
    const h = await harness();
    await h.say('unlink');
    const ask = h.sent()[0]!;
    expect(ask.type).toBe('interactive');
    expect(ask.buttons).toEqual([{ id: 'u:y', title: 'Disconnect' }, { id: 'u:n', title: 'Keep' }]);
    await h.deliver([{ id: 'wamid.t1', from: ANA, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'u:n', title: 'Keep' } } }]);
    expect(await findIdentity(h.env.DB, 'whatsapp', ANA)).not.toBeNull();
    await h.deliver([{ id: 'wamid.t2', from: ANA, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'u:y', title: 'Disconnect' } } }]);
    expect(await findIdentity(h.env.DB, 'whatsapp', ANA)).toBeNull();
    expect(h.forgotten).toEqual([h.ana.id]);
  });

  it('gives the help in words, for the chat with and without a coach', async () => {
    const off = await harness();
    await off.say('help');
    expect(off.sent()[0]!.text).toBe(HELP_NO_AI);
    expect(HELP_NO_AI).not.toContain('/');
    const on = await harness({ ai: true });
    await on.say('help');
    expect(on.sent()[0]!.text).toContain('I am the Fitwell coach, an AI');
  });
});

describe('with no coach, and with a key of their own', () => {
  it('answers free text, photos and voice notes with the fixed reply, and hands nothing on', async () => {
    const h = await harness({ ai: false });
    await h.say('had rice');
    await h.deliver([{ id: 'wamid.p', from: ANA, type: 'image', image: { id: 'M1' } }, { id: 'wamid.a', from: ANA, type: 'audio', audio: { id: 'M2' } }]);
    expect(h.queued).toEqual([]);
    expect(h.sent().map((s) => s.text)).toEqual(Array(3).fill(NO_AI_REPLY));
  });

  it('mentions the key where keys are possible, and hands a person with a working key their text', async () => {
    const h = await harness({ ai: false, keysHave: false });
    await h.say('had rice');
    expect(h.sent()[0]!.text).toBe(NO_AI_REPLY_KEYS);
    const k = await harness({ ai: false, keysHave: true });
    await k.say('had rice');
    expect(k.queued).toHaveLength(1);
  });

  it('never reads a key written into the chat: it asks to delete the message and to revoke the key', async () => {
    const h = await harness({ ai: true, keys: true });
    await h.say(`here: ${KEY}`);
    expect(h.queued).toEqual([]);
    const reply = h.sent()[0]!.text;
    expect(reply).toBe(keyPastedHere('Anthropic', 'https://mcp.fitwell.test/settings/key?t=T'));
    expect(reply).toContain('Delete for everyone');
    expect(reply).not.toContain('abcdefghijkl');
    expect(JSON.stringify(h.meta.calls)).not.toContain('abcdefghijkl');
  });
});

describe('photos, voice and the rest', () => {
  it('hands a photo with its caption, and a voice note, to the coach by reference, and shows "typing…"', async () => {
    const h = await harness({ ai: true });
    await h.deliver([{ id: 'wamid.p', from: ANA, type: 'image', image: { id: 'M1', caption: 'my lunch' } }, { id: 'wamid.a', from: ANA, type: 'audio', audio: { id: 'M2' } }]);
    expect(h.queued.map((q) => (q.item as { blocks: unknown[] }).blocks)).toEqual([
      [{ type: 'text', text: 'my lunch' }, { type: 'media', media: 'photo', fileId: 'M1' }],
      [{ type: 'media', media: 'voice', fileId: 'M2' }],
    ]);
    expect(h.reads()).toHaveLength(2);
  });

  it('says what it cannot read, and stays silent for a reaction', async () => {
    const h = await harness({ ai: true });
    await h.deliver([{ id: 'wamid.s', from: ANA, type: 'sticker' }, { id: 'wamid.r', from: ANA, type: 'reaction' }]);
    expect(h.sent().map((s) => s.text)).toEqual(['I can read text, photos and voice notes. That kind of message I cannot read yet.']);
    expect(h.queued).toEqual([]);
  });

  it('takes the Yes and No of a confirmation, only where there is a coach to answer', async () => {
    const h = await harness({ ai: true });
    await h.deliver([{ id: 'wamid.y', from: ANA, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'c:y:toolu_01ABC', title: 'Yes' } } }]);
    expect(h.queued.map((q) => q.item)).toEqual([{ kind: 'answer', channel: 'whatsapp', externalId: ANA, yes: true, id: 'toolu_01ABC', receivedAt: 5_000_000 }]);
    const off = await harness({ ai: false });
    await off.deliver([{ id: 'wamid.y', from: ANA, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'c:y:toolu_01ABC', title: 'Yes' } } }]);
    expect(off.queued).toEqual([]);
  });

  it('tells someone who is not connected so when they tap an old button', async () => {
    const h = await harness({ ai: true });
    await h.deliver([{ id: 'wamid.y', from: '4570009999', type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'c:y:x', title: 'Yes' } } }]);
    expect(h.sent().map((s) => s.text)).toEqual([NOT_CONNECTED]);
  });
});

describe('what goes out', () => {
  it('is split under WhatsApp\'s limit at paragraph breaks, losing nothing', () => {
    const para = 'word '.repeat(500).trim();
    const text = [para, para, para].join('\n\n');
    const parts = splitText(text);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(MAX_TEXT);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));
    expect(splitText('x'.repeat(10_000)).every((p) => p.length <= MAX_TEXT)).toBe(true);
    expect(splitText('   ')).toEqual([]);
  });

  it('turns the other apps\' marks into WhatsApp\'s and drops any other tag', () => {
    expect(toWhatsApp('Logged <b>300 g</b> of <i>rice</i> and **more** <script>x</script>')).toBe('Logged *300 g* of _rice_ and *more* x');
    expect(toWhatsApp('a &lt; b &amp; c')).toBe('a < b & c');
  });

  it('puts the whole action in a message and asks with Yes and No buttons, which carry the change\'s id', () => {
    const action = 'send to friend (note: ' + 'x'.repeat(2_000) + ')';
    const out = renderReply({ type: 'confirm', text: 'I will send it.', action, id: 'toolu_01ABC' });
    const texts = out.filter((o) => o.kind === 'text');
    expect(texts.map((t) => t.text).join('\n')).toContain('*Will run:*');
    expect(texts.map((t) => t.text).join('')).toContain('x'.repeat(2_000));
    const last = out.at(-1)!;
    expect(last).toEqual({ kind: 'buttons', text: CONFIRM_QUESTION, buttons: [{ id: 'c:y:toolu_01ABC', title: 'Yes' }, { id: 'c:n:toolu_01ABC', title: 'No' }] });
    if (last.kind === 'buttons') {
      expect(last.text.length).toBeLessThanOrEqual(1024);
      for (const b of last.buttons) expect(b.title.length).toBeLessThanOrEqual(20);
    }
  });

  it('still asks when the model wrote nothing', () => {
    const [first] = renderReply({ type: 'confirm', text: '', action: 'delete item (id: 3)', id: 'x' });
    expect(first).toEqual({ kind: 'text', text: '*Will run:* delete item (id: 3)' });
  });

  it('is sent to the person\'s number, text then buttons, through the same sender the coach uses', async () => {
    const meta = fakeMeta();
    await whatsappSender(meta.api).send({ channel: 'whatsapp', externalId: ANA }, { type: 'confirm', text: 'Delete it?', action: 'delete item (id: 7)', id: 'toolu_1' });
    expect(meta.calls.map((c) => [c.url, c.auth, c.body.to, c.body.type])).toEqual([
      [`https://graph.facebook.com/v23.0/${PHONE}/messages`, 'Bearer TOKEN', ANA, 'text'],
      [`https://graph.facebook.com/v23.0/${PHONE}/messages`, 'Bearer TOKEN', ANA, 'interactive'],
    ]);
  });

  it('gives up quietly on a person whose 24 hours have passed, and says it for any other failure', async () => {
    const closed = fakeMeta({ code: 131047, message: 'Re-engagement message' });
    await expect(whatsappSender(closed.api).send({ channel: 'whatsapp', externalId: ANA }, { type: 'text', text: 'hi' })).resolves.toBeUndefined();
    const bad = fakeMeta({ code: 190, message: 'Invalid OAuth access token', status: 401 });
    await expect(whatsappSender(bad.api).send({ channel: 'whatsapp', externalId: ANA }, { type: 'text', text: 'hi' })).rejects.toMatchObject({ badToken: true });
  });
});

describe('views from the coach', () => {
  const links = { publicUrl: 'https://mcp.fitwell.test', secret: APP_SECRET };
  const to = { channel: 'whatsapp' as const, externalId: ANA };

  it('go out as a button each, after the text, with the exercise of a lift in the address', async () => {
    const meta = fakeMeta();
    await whatsappSender(meta.api, undefined, links).send(to, { type: 'text', text: 'Here you go.', views: [{ view: 'dashboard' }, { view: 'lift', query: 'bench press' }] });
    const types = meta.calls.map((c) => c.body.type);
    expect(types).toEqual(['text', 'interactive', 'interactive']);
    const urls = meta.calls.slice(1).map((c) => (c.body.interactive as { action: { parameters: { url: string } } }).action.parameters.url);
    expect(urls[0]).toMatch(/^https:\/\/mcp\.fitwell\.test\/app\/view\?v=dashboard#link=/);
    expect(urls[1]).toMatch(/^https:\/\/mcp\.fitwell\.test\/app\/view\?v=lift&q=bench%20press#link=/);
    // One pass for the whole reply.
    expect(urls[0]!.split('#link=')[1]).toBe(urls[1]!.split('#link=')[1]);
  });

  it('are left out where links are not set up, and a plain reply is just its text', async () => {
    const meta = fakeMeta();
    await whatsappSender(meta.api).send(to, { type: 'text', text: 'Here you go.', views: [{ view: 'dashboard' }] });
    expect(meta.calls.map((c) => c.body.type)).toEqual(['text']);
  });
});

describe('the Graph API client', () => {
  it('reads Meta\'s error into words, with its code, and nothing of the request', async () => {
    const meta = fakeMeta({ code: 131030, message: 'Recipient phone number not in allowed list' });
    const err = await meta.api.sendText(ANA, 'hi').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WhatsAppError);
    expect((err as WhatsAppError).notAllowed).toBe(true);
    expect((err as WhatsAppError).message).toBe('WhatsApp sendText failed (131030): Recipient phone number not in allowed list');
    expect((err as WhatsAppError).message).not.toContain('TOKEN');
    expect((err as WhatsAppError).message).not.toContain(ANA);
  });

  it('marks a message read, with "typing…" only when asked', async () => {
    const meta = fakeMeta();
    await meta.api.markRead('wamid.1');
    await meta.api.markRead('wamid.2', true);
    expect(meta.calls.map((c) => c.body)).toEqual([{ messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.1' }, { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.2', typing_indicator: { type: 'text' } }]);
  });

  it('calls the global fetch the way the Workers runtime requires (not as a method of the client)', async () => {
    vi.stubGlobal('fetch', function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation: function called with incorrect `this` reference');
      return Promise.resolve(new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] })));
    });
    try {
      expect(await new WhatsAppApi('T', PHONE).sendText(ANA, 'hi')).toEqual({ messages: [{ id: 'wamid.1' }] });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('photos and voice notes', () => {
  const media = (info: { url?: string; mime_type?: string; file_size?: number }, bytes = new Uint8Array([1, 2, 3])) => {
    const calls: string[] = [];
    const doFetch = (async (url: string) => {
      calls.push(url);
      return url.includes('/MEDIA') ? new Response(JSON.stringify(info), { headers: { 'content-type': 'application/json' } }) : new Response(bytes);
    }) as unknown as typeof fetch;
    return { api: new WhatsAppApi('TOKEN', PHONE, doFetch), calls };
  };

  it('turns a photo into an image block, fetched with the token', async () => {
    const m = media({ url: 'https://lookaside.example/photo', mime_type: 'image/jpeg', file_size: 3 });
    const blocks = await resolveWhatsAppMedia(m.api, { type: 'media', media: 'photo', fileId: 'MEDIA1' }, undefined);
    expect(blocks).toEqual([{ type: 'image', mediaType: 'image/jpeg', data: 'AQID' }]);
    expect(m.calls).toEqual(['https://graph.facebook.com/v23.0/MEDIA1', 'https://lookaside.example/photo']);
  });

  it('refuses a photo that is too big or not a picture, in words for the person', async () => {
    await expect(resolveWhatsAppMedia(media({ url: 'u', mime_type: 'image/jpeg', file_size: MAX_PHOTO_BYTES + 1 }).api, { type: 'media', media: 'photo', fileId: 'MEDIA1' }, undefined)).rejects.toBeInstanceOf(MediaError);
    await expect(resolveWhatsAppMedia(media({ url: 'u', mime_type: 'application/pdf' }).api, { type: 'media', media: 'photo', fileId: 'MEDIA1' }, undefined)).rejects.toThrow(/JPEG, PNG or WebP/);
    await expect(resolveWhatsAppMedia(media({}).api, { type: 'media', media: 'photo', fileId: 'MEDIA1' }, undefined)).rejects.toThrow(/could not get that photo/);
  });

  it('turns a voice note into its transcript, marked as machine made, and says so when it cannot', async () => {
    const m = media({ url: 'https://lookaside.example/voice', mime_type: 'audio/ogg; codecs=opus', file_size: 3 });
    const blocks = await resolveWhatsAppMedia(m.api, { type: 'media', media: 'voice', fileId: 'MEDIA2' }, { transcribe: async () => 'two eggs and toast' });
    expect(blocks).toEqual([{ type: 'text', text: '[Voice note, transcribed by machine and possibly inexact] two eggs and toast' }]);
    await expect(resolveWhatsAppMedia(m.api, { type: 'media', media: 'voice', fileId: 'MEDIA2' }, undefined)).rejects.toThrow(/cannot listen/);
    await expect(resolveWhatsAppMedia(m.api, { type: 'media', media: 'voice', fileId: 'MEDIA2' }, { transcribe: async () => '' })).rejects.toThrow(/could not hear/);
    await expect(resolveWhatsAppMedia(m.api, { type: 'media', media: 'voice', fileId: 'MEDIA2' }, { transcribe: async () => Promise.reject(new Error('unsupported format')) })).rejects.toThrow(/could not turn that voice note into text/);
  });
});

describe('the route in the Worker', () => {
  const secrets = { WHATSAPP_TOKEN: 'T', WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_PHONE_ID: PHONE, WHATSAPP_VERIFY_TOKEN: VERIFY };
  const run = (env: Env, path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://mcp.fitwell.test/channels/whatsapp${path}`, init), env, ctx);

  it('is not there until all four secrets are set', async () => {
    const { env } = createTestEnv();
    expect((await run(env, '')).status).toBe(404);
    for (const missing of Object.keys(secrets)) {
      const { env: partial } = createTestEnv({ ...secrets, [missing]: undefined } as unknown as Partial<Env>);
      expect((await run(partial, `?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1`)).status, missing).toBe(404);
    }
  });

  it('answers Meta\'s handshake once they are, and refuses an unsigned delivery', async () => {
    const { env } = createTestEnv(secrets as unknown as Partial<Env>);
    const ok = await run(env, `?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=abc123`);
    expect([ok.status, await ok.text()]).toEqual([200, 'abc123']);
    expect((await run(env, '?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1')).status).toBe(403);
    expect((await run(env, '', { method: 'POST', body: '{}' })).status).toBe(401);
  });
});

describe('the privacy notice', () => {
  const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

  it('says what WhatsApp means (the phone number, Meta, the 24 hours) only where WhatsApp is set up', () => {
    expect(plain(privacyBody('hello@fitwell.test', false))).not.toContain('WhatsApp');
    const withIt = plain(privacyBody('hello@fitwell.test', false, false, true));
    expect(withIt).toContain('your phone number as the id of your chat');
    expect(withIt).toContain("Meta's own terms and privacy policy");
    expect(withIt).toContain('within 24 hours of your last message');
  });

  it('follows the server: the page has the WhatsApp paragraph once the secrets are set', async () => {
    const off = createTestEnv().env;
    const on = createTestEnv({ WHATSAPP_TOKEN: 'T', WHATSAPP_APP_SECRET: APP_SECRET, WHATSAPP_PHONE_ID: PHONE, WHATSAPP_VERIFY_TOKEN: VERIFY } as unknown as Partial<Env>).env;
    const page = async (env: Env) => plain(await (await worker.fetch(new Request('https://mcp.fitwell.test/privacy'), env, ctx)).text());
    expect(await page(off)).not.toContain('your phone number as the id of your chat');
    expect(await page(on)).toContain('your phone number as the id of your chat');
  });
});

