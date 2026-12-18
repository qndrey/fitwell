// Messages answered by code, with no model (T10): what is recognised (exactly, and nothing looser), and what each one does.
import { describe, expect, it } from 'vitest';
import { parsePlain, runPlain, type PlainCommand } from '../src/channels/plain';
import { handleTelegram, type TelegramDeps } from '../src/channels/telegram/webhook';
import { TelegramApi } from '../src/channels/telegram/api';
import type { Inbound } from '../src/coach/conversation';
import { linkIdentity } from '../src/data/channels';
import { addDays } from '@fitwell/core/domain/dates';
import { todayIn } from '../src/data/time';
import { cachedOff } from '../src/data/offCache';
import { createTestEnv } from './support/env';
import { call, connectAs, offlineOff, signedInUser } from './support/mcp';

describe('what is a plain command', () => {
  const yes: [string, PlainCommand][] = [
    ['/today', { kind: 'today' }],
    ['/today@fitwell_bot', { kind: 'today' }],
    ['/streak', { kind: 'streak' }],
    ['/streaks', { kind: 'streak' }],
    ['/week', { kind: 'week' }],
    ['/dashboard', { kind: 'view', view: 'dashboard' }],
    ['/mealplan', { kind: 'view', view: 'meal_plan' }],
    ['/water', { kind: 'water', ml: 250 }],
    ['/water 500', { kind: 'water', ml: 500 }],
    ['/water 500ml', { kind: 'water', ml: 500 }],
    ['water', { kind: 'water', ml: 250 }],
    ['250 ml', { kind: 'water', ml: 250 }],
    ['+330 ml water', { kind: 'water', ml: 330 }],
    ['water 400', { kind: 'water', ml: 400 }],
    ['same as yesterday', { kind: 'again' }],
    ['Same as yesterday.', { kind: 'again' }],
    ['same breakfast as yesterday', { kind: 'again', slot: 'breakfast' }],
    ['same lunch yesterday', { kind: 'again', slot: 'lunch' }],
    ['the same dinner as yesterday!', { kind: 'again', slot: 'dinner' }],
    ['repeat yesterday', { kind: 'again' }],
    ["repeat yesterday's snacks", { kind: 'again', slot: 'snacks' }],
    ['same snack as yesterday', { kind: 'again', slot: 'snacks' }],
  ];
  for (const [text, want] of yes) it(`"${text}"`, () => expect(parsePlain(text)).toEqual(want));

  const no = [
    'same as yesterday but with more rice', // anything extra is for a model
    'same but double',
    'same as yesterday, plus a coffee',
    'had the same as yesterday for lunch',
    'repeat',
    '/water lots',
    '/water 5',
    '/water 5000',
    '10 ml',
    '/today please',
    '/help',
    '/stop',
    'what is my water goal',
    'how much water did I drink',
    'dashboard',
    'streak',
    '',
  ];
  for (const text of no) it(`leaves "${text}" to a model or another command`, () => expect(parsePlain(text)).toBeNull());
});

async function person() {
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'ana@example.com');
  const client = await connectAs(env, user);
  const serverDeps = () => ({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} });
  const deps = { db: env.DB, serverDeps, now: () => Date.now() };
  const today = todayIn('Europe/Copenhagen');
  return { env, user, client, deps, today, run: (cmd: PlainCommand) => runPlain(deps, user.id, cmd) };
}

describe('what each does', () => {
  it('/today: the day so far against the goals', async () => {
    const p = await person();
    await call(p.client, 'set_goals', { kcal: 2000, protein_g: 140 });
    await call(p.client, 'log_food', { slot: 'breakfast', items: [{ food_id: 'frida:59', grams: 300 }] });
    const r = await p.run({ kind: 'today' });
    expect(r.text).toMatch(/^Today so far: [\d,]+ of 2,000 kcal, [\d,]+ of 140 g protein\./);
    expect(r.text).toMatch(/kcal left|kcal over/);
  });

  it('/today with nothing yet still says something', async () => {
    const p = await person();
    expect((await p.run({ kind: 'today' })).text).toMatch(/^Today so far: 0 kcal, 0 g protein\./);
  });

  it('/streak and /week read the same data the summaries do', async () => {
    const p = await person();
    await call(p.client, 'log_food', { slot: 'lunch', items: [{ food_id: 'frida:59', grams: 300 }] });
    const streak = (await p.run({ kind: 'streak' })).text;
    expect(streak).toContain('Logging: 1 day in a row');
    expect(streak).toContain('Training:');
    const week = (await p.run({ kind: 'week' })).text;
    expect(week).toMatch(/^Your week, \d+ \w+ to \d+ \w+\./);
    expect(week).toContain('Food: logged on 1 of 7 days');
    // And the full weekly review, as the same view as in Claude, one tap away.
    expect((await p.run({ kind: 'week' })).views).toEqual([{ view: 'review' }]);
  });

  it('/water adds to today and says how much, every time', async () => {
    const p = await person();
    expect((await p.run({ kind: 'water', ml: 250 })).text).toBe('Added 250 ml of water.');
    await p.run({ kind: 'water', ml: 300 });
    const day = (await call(p.client, 'show_today')).data as { today: { waterMl: number } };
    expect(day.today.waterMl).toBe(550);
  });

  it('/dashboard and /mealplan give the button and nothing else', async () => {
    const p = await person();
    expect(await p.run({ kind: 'view', view: 'dashboard' })).toEqual({ text: 'Here you go.', views: [{ view: 'dashboard' }] });
    expect(await p.run({ kind: 'view', view: 'meal_plan' })).toEqual({ text: 'Here you go.', views: [{ view: 'meal_plan' }] });
  });

  it('"same as yesterday" logs what was logged yesterday, through the same tool the coach uses', async () => {
    const p = await person();
    const yesterday = addDays(p.today, -1);
    await call(p.client, 'log_food', { day: yesterday, slot: 'breakfast', items: [{ food_id: 'frida:59', grams: 200 }] });
    await call(p.client, 'log_food', { day: yesterday, slot: 'dinner', items: [{ food_id: 'frida:413', grams: 150 }] });
    const r = await p.run({ kind: 'again', slot: 'breakfast' });
    expect(r.text).toMatch(/^Logged again from yesterday \(breakfast\): .+\. About \d+ kcal\./);
    const log = (await call(p.client, 'get_food_log', {})).data as { entries: { slot: string }[] };
    expect(log.entries.map((e) => e.slot)).toEqual(['breakfast']);
    // The whole day, when no meal is named.
    await p.run({ kind: 'again' });
    expect(((await call(p.client, 'get_food_log', {})).data as { entries: unknown[] }).entries).toHaveLength(3);
  });

  it('"same as yesterday" says so when there was nothing yesterday, and logs nothing', async () => {
    const p = await person();
    const r = await p.run({ kind: 'again' });
    expect(r.text).toMatch(/^I could not repeat that: .*nothing logged/i);
    expect(((await call(p.client, 'get_food_log', {})).data as { entries: unknown[] }).entries).toHaveLength(0);
  });

  it('"same as yesterday" keeps the allergy note', async () => {
    const p = await person();
    await call(p.client, 'save_custom_food', { name: 'Peanut butter', per100g: { kcal: 600, protein: 25, carbs: 20, fat: 50 } });
    const found = (await call(p.client, 'search_foods', { query: 'peanut butter' })).data as { foods?: { id: string }[]; results?: { id: string }[] };
    const id = (found.foods ?? found.results ?? [])[0]?.id;
    expect(id).toBeDefined();
    await call(p.client, 'log_food', { day: addDays(p.today, -1), slot: 'lunch', items: [{ food_id: id, grams: 30 }] });
    const set = await call(p.client, 'update_profile', { diet: { allergies: ['peanut'] } });
    expect(set.isError).toBe(false);
    expect((await p.run({ kind: 'again' })).text).toContain('Allergy note:');
  });
});

describe('in the chat', () => {
  async function chat() {
    const p = await person();
    await linkIdentity(p.env.DB, p.user.id, 'telegram', '1001', 'Ana');
    const calls: { method: string; body: Record<string, unknown> }[] = [];
    const api = new TelegramApi('T', (async (url: string, init: { body: string }) => (calls.push({ method: url.split('/').pop()!, body: JSON.parse(init.body) }), new Response(JSON.stringify({ ok: true, result: { message_id: 1 } })))) as unknown as typeof fetch);
    const queued: Inbound[] = [];
    const background: Promise<unknown>[] = [];
    let plainCalls = 0;
    const deps: TelegramDeps = {
      db: p.env.DB, secret: 'secret', api, mailer: { send: async () => {} }, ai: true, publicUrl: 'https://mcp.fitwell.test', forget: async () => {},
      plain: async (userId, cmd) => (plainCalls++, runPlain(p.deps, userId, cmd)),
      enqueue: async (_u, item) => void queued.push(item), waitUntil: (x) => void background.push(x),
    };
    let n = 0;
    const say = async (text: string) => {
      await handleTelegram(new Request('https://x', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'secret' }, body: JSON.stringify({ update_id: ++n, message: { message_id: 1, from: { id: 1001 }, chat: { id: 1001, type: 'private' }, text } }) }), deps);
      await Promise.all(background.splice(0));
    };
    return { ...p, calls, queued, say, plainCalls: () => plainCalls };
  }

  it('answers a command by code: the reply is sent, and the coach never hears of it', async () => {
    const c = await chat();
    await c.say('/today');
    expect(c.queued).toEqual([]);
    expect(c.plainCalls()).toBe(1);
    expect(String(c.calls.at(-1)!.body.text)).toMatch(/^Today so far:/);
  });

  it('answers water, and the exact phrase, by code', async () => {
    const c = await chat();
    await c.say('250 ml');
    expect(String(c.calls.at(-1)!.body.text)).toBe('Added 250 ml of water.');
    await c.say('same as yesterday');
    expect(String(c.calls.at(-1)!.body.text)).toContain('I could not repeat that');
    expect(c.queued).toEqual([]);
  });

  it('gives /week as its numbers with the full weekly review as a Mini App button under them', async () => {
    const c = await chat();
    await c.say('/week');
    const sent = c.calls.at(-1)!.body;
    expect(String(sent.text)).toMatch(/^Your week, /);
    expect(sent.reply_markup).toEqual({ inline_keyboard: [[{ text: 'Weekly review', web_app: { url: 'https://mcp.fitwell.test/app/view?v=review' } }]] });
  });

  it('gives /dashboard as a Mini App button', async () => {
    const c = await chat();
    await c.say('/dashboard');
    expect(c.calls.at(-1)!.body.reply_markup).toEqual({ inline_keyboard: [[{ text: 'Dashboard', web_app: { url: 'https://mcp.fitwell.test/app/view?v=dashboard' } }]] });
  });

  it('leaves everything else to the coach, including a phrase with anything extra', async () => {
    const c = await chat();
    await c.say('same as yesterday but with more rice');
    await c.say('had 2 eggs');
    expect(c.plainCalls()).toBe(0);
    expect(c.queued).toHaveLength(2);
  });

  it('says it did not work, and does not go quiet, when a command fails', async () => {
    const c = await chat();
    const fail = async () => {
      throw new Error('boom');
    };
    const calls: string[] = [];
    const api = new TelegramApi('T', (async (_url: string, init: { body: string }) => (calls.push(String(JSON.parse(init.body).text)), new Response(JSON.stringify({ ok: true, result: { message_id: 1 } })))) as unknown as typeof fetch);
    const bg: Promise<unknown>[] = [];
    await handleTelegram(new Request('https://x', { method: 'POST', headers: { 'X-Telegram-Bot-Api-Secret-Token': 'secret' }, body: JSON.stringify({ update_id: 99, message: { message_id: 1, from: { id: 1001 }, chat: { id: 1001, type: 'private' }, text: '/week' } }) }), { db: c.env.DB, secret: 'secret', api, mailer: { send: async () => {} }, ai: true, publicUrl: 'https://x', forget: async () => {}, plain: fail, enqueue: async () => {}, waitUntil: (x) => void bg.push(x) });
    await Promise.all(bg);
    expect(calls).toEqual(['That did not work. Try again, or tell me in words.']);
  });
});
