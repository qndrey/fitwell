// Reminders by chat (T6): the digests go to a connected chat app instead of email, with email as the fallback; and the morning check-in, which only exists in chat.
import type { Client } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Mail, Mailer } from '../src/auth/mailer';
import { canTextFirst, registerConnector } from '../src/channels/registry';
import type { CoachReply, Recipient } from '../src/channels/types';
import { linkIdentity, setNotify } from '../src/data/channels';
import { unsubscribe } from '../src/data/digests';
import { chatAssigned, chatMorning, chatNudge, STOP_HINT } from '../src/digests/chatText';
import { chatDelivery } from '../src/digests/chat';
import { runDigests } from '../src/digests/run';
import type { User } from '../src/data/users';
import type { TodayView } from '../src/analytics/todayTypes';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

const SUNDAY_18_30_CPH = Date.parse('2026-11-01T17:30:00Z');
const MONDAY_08_00_CPH = Date.parse('2026-11-02T07:00:00Z');
const MONDAY_03_00_CPH = Date.parse('2026-11-02T02:00:00Z');
const WEDNESDAY_19_00_CPH = Date.parse('2026-11-04T18:00:00Z');

let env: Env;
let mails: Mail[];
let chats: { to: Recipient; text: string }[];
let chatDown: boolean;
let mailer: Mailer;
let ana: User;
let anaC: Client;

beforeEach(async () => {
  env = createTestEnv().env;
  mails = [];
  chats = [];
  chatDown = false;
  mailer = { send: async (m) => void mails.push(m) };
  // Telegram's sender in these tests: records what would be texted.
  registerConnector('telegram', () => ({
    send: async (to, reply: CoachReply) => {
      if (chatDown) throw new Error('telegram is down');
      chats.push({ to, text: reply.type === 'text' ? reply.text : reply.text });
    },
  }));
  ana = await signedInUser(env, 'ana@example.com');
  anaC = await connectAs(env, ana, undefined, { telegramBot: 'fitwell_coach_bot' });
});

const run = (now: number) => runDigests({ db: env.DB, mailer, publicUrl: 'https://mcp.fitwell.test', now: () => now, chat: chatDelivery(env.DB, env) });
const link = () => linkIdentity(env.DB, ana.id, 'telegram', '1001', 'Ana');
const profile = (args: Record<string, unknown>) => call(anaC, 'update_profile', args);
const logWeek = async () => {
  for (const d of ['2026-10-27', '2026-10-28', '2026-10-30']) await call(anaC, 'log_food', { day: d, items: [{ food_id: 'frida:59', grams: 300 }] });
  await call(anaC, 'log_cardio', { activity_id: 'act:run-10', duration_min: 30, day: '2026-10-29' });
};

describe('the weekly summary by chat', () => {
  beforeEach(async () => {
    await logWeek();
    await profile({ email_digests: { weekly_review: true } });
  });

  it('goes to the connected chat instead of email, with the facts and how to pause, once', async () => {
    await link();
    expect(await run(SUNDAY_18_30_CPH)).toEqual({ weekly: 1, nudge: 0, assigned: 0, coach: 0, failed: 0 });
    expect(mails).toEqual([]);
    expect(chats).toHaveLength(1);
    expect(chats[0]!.to).toEqual({ channel: 'telegram', externalId: '1001' });
    expect(chats[0]!.text).toContain('Your week, 26 Oct to 1 Nov.');
    expect(chats[0]!.text).toContain('Training: 1 workout (1 cardio)');
    expect(chats[0]!.text).toContain('Food: logged on 3 of 7 days');
    expect(chats[0]!.text.endsWith(STOP_HINT.telegram)).toBe(true);
    // No email-only wording in a chat message.
    expect(chats[0]!.text).not.toMatch(/ask your agent|Unsubscribe/);
    await run(SUNDAY_18_30_CPH + 20 * 60_000);
    expect(chats).toHaveLength(1);
  });

  it('goes by email when no chat is connected, as before', async () => {
    await run(SUNDAY_18_30_CPH);
    expect(mails).toHaveLength(1);
    expect(chats).toEqual([]);
  });

  it('goes by email again after /stop pauses the chat', async () => {
    await link();
    await setNotify(env.DB, ana.id, 'telegram', false);
    await run(SUNDAY_18_30_CPH);
    expect(chats).toEqual([]);
    expect(mails).toHaveLength(1);
  });

  it('follows the person\'s choice: email only, or both', async () => {
    await link();
    await profile({ chat_reminders: { deliver_via: 'email' } });
    await run(SUNDAY_18_30_CPH);
    expect([mails.length, chats.length]).toEqual([1, 0]);
    await env.DB.prepare('DELETE FROM digest_log').run();
    mails.length = 0;
    await profile({ chat_reminders: { deliver_via: 'both' } });
    await run(SUNDAY_18_30_CPH);
    expect([mails.length, chats.length]).toEqual([1, 1]);
  });

  it('falls back to email when the chat app cannot be reached, so a reminder is not lost, and still counts once', async () => {
    await link();
    chatDown = true;
    const r = await run(SUNDAY_18_30_CPH);
    expect(r.weekly).toBe(1);
    expect(mails).toHaveLength(1);
    chatDown = false;
    await run(SUNDAY_18_30_CPH + 20 * 60_000);
    expect([mails.length, chats.length]).toEqual([1, 0]);
  });

  it('is not sent in the middle of the night', async () => {
    await link();
    await run(Date.parse('2026-11-01T03:00:00Z'));
    expect([mails.length, chats.length]).toEqual([0, 0]);
  });
});

describe('the nudge by chat', () => {
  it('says how long it has been, in chat words', async () => {
    await call(anaC, 'log_food', { day: '2026-10-30', items: [{ food_id: 'frida:59', grams: 300 }] });
    await profile({ email_digests: { inactivity_nudge: true } });
    await link();
    await run(WEDNESDAY_19_00_CPH);
    expect(chats).toHaveLength(1);
    expect(chats[0]!.text).toContain('Nothing logged since Friday 30 Oct, 5 days ago.');
    expect(chats[0]!.text).toContain('Tell me what you ate');
    expect(mails).toEqual([]);
  });
});

describe('the morning check-in', () => {
  beforeEach(async () => {
    await call(anaC, 'set_goals', { kcal: 2000, protein_g: 140 });
  });

  it('is off until asked for, and shows in get_profile', async () => {
    await link();
    expect((await call(anaC, 'get_profile')).data.chatReminders).toEqual({ morningCheckIn: false, deliverVia: 'auto' });
    await run(MONDAY_08_00_CPH);
    expect(chats).toEqual([]);
    const on = await profile({ chat_reminders: { morning_checkin: true } });
    expect(on.data.chatReminders).toEqual({ morningCheckIn: true, deliverVia: 'auto' });
  });

  it('goes to the chat in the local morning, once a day, with the day\'s goals', async () => {
    await profile({ chat_reminders: { morning_checkin: true } });
    await link();
    expect(await run(MONDAY_08_00_CPH)).toMatchObject({ morning: 1, failed: 0 });
    expect(chats).toHaveLength(1);
    expect(chats[0]!.text).toContain('Good morning.');
    expect(chats[0]!.text).toContain("Today's goals: 2,000 kcal and 140 g protein.");
    expect(chats[0]!.text.endsWith(STOP_HINT.telegram)).toBe(true);
    expect(mails).toEqual([]);
    await run(MONDAY_08_00_CPH + 30 * 60_000);
    expect(chats).toHaveLength(1);
  });

  it('is never emailed: nothing is sent or recorded for someone without a chat, who can still get it once they connect', async () => {
    await profile({ chat_reminders: { morning_checkin: true } });
    await run(MONDAY_08_00_CPH);
    expect([mails.length, chats.length]).toEqual([0, 0]);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM digest_log WHERE kind = 'morning'").first<number>('n'))).toBe(0);
    await link();
    await run(MONDAY_08_00_CPH + 30 * 60_000);
    expect(chats).toHaveLength(1);
  });

  it('is not sent at night, in the evening, or to someone who chose email only or paused the chat', async () => {
    await profile({ chat_reminders: { morning_checkin: true } });
    await link();
    await run(MONDAY_03_00_CPH);
    await run(Date.parse('2026-11-02T17:30:00Z'));
    await profile({ chat_reminders: { deliver_via: 'email' } });
    await run(MONDAY_08_00_CPH);
    await profile({ chat_reminders: { deliver_via: 'auto' } });
    await setNotify(env.DB, ana.id, 'telegram', false);
    await run(MONDAY_08_00_CPH);
    expect(chats).toEqual([]);
  });

  it('can be switched off from its own unsubscribe secret', async () => {
    await profile({ chat_reminders: { morning_checkin: true } });
    const token = (await env.DB.prepare('SELECT digest_token FROM profiles WHERE user_id = ?').bind(ana.id).first<string>('digest_token'))!;
    expect(await unsubscribe(env.DB, ana.id, token, 'morning')).toBe(true);
    expect((await call(anaC, 'get_profile')).data.chatReminders).toMatchObject({ morningCheckIn: false });
  });
});

describe('texting first', () => {
  it('is always allowed on Telegram and iMessage, and on WhatsApp only within a day of their last message', () => {
    const now = 10 * 86_400_000;
    expect(canTextFirst({ channel: 'telegram', lastInboundAt: null }, now)).toBe(true);
    expect(canTextFirst({ channel: 'imessage', lastInboundAt: 0 }, now)).toBe(true);
    expect(canTextFirst({ channel: 'whatsapp', lastInboundAt: now - 3_600_000 }, now)).toBe(true);
    expect(canTextFirst({ channel: 'whatsapp', lastInboundAt: now - 25 * 3_600_000 }, now)).toBe(false);
    expect(canTextFirst({ channel: 'whatsapp', lastInboundAt: null }, now)).toBe(false);
  });

  it('leaves out a paused chat and a WhatsApp chat outside its window', async () => {
    await link();
    await linkIdentity(env.DB, ana.id, 'whatsapp', '+4512345678', null, 0);
    const delivery = chatDelivery(env.DB, env);
    expect(await delivery.targets(ana.id, 25 * 3_600_000)).toEqual([{ channel: 'telegram', externalId: '1001' }]);
    await setNotify(env.DB, ana.id, 'telegram', false);
    expect(await delivery.targets(ana.id, 25 * 3_600_000)).toEqual([]);
  });
});

describe('the chat texts', () => {
  const view = (over: Partial<TodayView> = {}): TodayView =>
    ({ day: '2026-11-02', slot: 'breakfast', goals: { kcal: null, proteinG: null }, eaten: { kcal: 0, protein: 0, carbs: 0, fat: 0 }, remaining: { kcal: null, protein: null }, planned: [], quickAdd: [], waterMl: 0, waterGoalMl: null, steps: null, training: { doneToday: [], suggested: null }, ...over }) as TodayView;

  it('has nothing to say in the morning when there is no goal, plan or training', () => {
    expect(chatMorning(view())).toBeNull();
  });

  it('tells the plan and the training that is waiting', () => {
    const text = chatMorning(view({ planned: [{ slot: 'lunch', items: [{ name: 'Chicken and rice', kcal: 600, logged: false }], kcal: 600, allLogged: false }], training: { doneToday: [], suggested: { templateId: 't', name: 'Pull day', daysSince: 6 } } }))!;
    expect(text).toContain('Planned: lunch (Chicken and rice).');
    expect(text).toContain('Training: "Pull day" has waited longest (6 days since).');
  });

  it('puts a coach\'s workout before the suggestion', () => {
    const text = chatMorning(view({ training: { doneToday: [], suggested: { templateId: 't', name: 'Pull day', daysSince: 6 }, assigned: [{ assignmentId: 'a', name: 'Leg day', from: 'Coach Bo', summary: '', dueOn: '2026-11-02', note: null, started: false }] } }))!;
    expect(text).toContain('Training: Leg day from Coach Bo (due today).');
    expect(text).not.toContain('Pull day');
  });

  it('speaks to the coach in the chat, not to Claude', () => {
    expect(chatNudge({ lastDay: '2026-10-30', daysAgo: 5 })).not.toMatch(/Claude|your agent/);
    expect(chatAssigned({ today: '2026-11-02', items: [{ name: 'Leg day', from: 'Coach Bo', dueOn: '2026-11-02' }] })).toContain('Say "start it"');
  });
});
