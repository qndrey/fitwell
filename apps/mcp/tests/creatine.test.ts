// Creatine: off until the person asks to track it, then a button and a reminder with every food log until it is logged that day.
import { addDays, weekStart } from '@fitwell/core/domain/dates';
import type { Client } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { creatineDay } from '../src/analytics/creatine';
import { doseLeft, type CreatineDay } from '../src/analytics/creatineTypes';
import type { WeekReview } from '../src/analytics/reviewTypes';
import type { TodayView } from '../src/analytics/todayTypes';
import { todayIn } from '../src/data/time';
import { chatToday } from '../src/digests/chatText';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

const today = todayIn('Europe/Copenhagen'); // the default time zone of a new profile
let env: Env;
let client: Client;
beforeEach(async () => {
  env = createTestEnv().env;
  client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
});

const eat = async (day = today, c = client) => (await call(c, 'log_food', { day, items: [{ food_id: 'frida:413', grams: 100 }] })).data as unknown as { creatine?: CreatineDay };
const view = async () => ((await call(client, 'show_today')).data as unknown as { today: TodayView }).today;
const track = (g: number | null = 5) => call(client, 'set_goals', { creatine_g: g });

describe('the reminder', () => {
  const at = (minute: number, takenG?: number, day = '2027-01-05') => creatineDay({ day, today: '2027-01-05', minute, goalG: 5, takenG });
  it('is there until the usual amount is logged, and says when it is evening from 18:00', () => {
    expect(at(8 * 60)).toEqual({ day: '2027-01-05', goalG: 5, takenG: 0, reminder: 'Creatine (5 g) is not logged yet today.' });
    expect(at(18 * 60 - 1)?.evening).toBeUndefined();
    expect(at(18 * 60)).toMatchObject({ evening: true, reminder: 'Creatine (5 g) is not logged yet today, and it is evening.' });
    expect(at(18 * 60, 3)?.reminder).toBe('3 g of 5 g creatine logged today, and it is evening.');
    expect(at(18 * 60, 5)).toEqual({ day: '2027-01-05', goalG: 5, takenG: 5 });
  });
  it('is never about another day, and nothing is there for someone who does not track it', () => {
    expect(at(20 * 60, 0, '2027-01-04')).toEqual({ day: '2027-01-04', goalG: 5, takenG: 0 });
    expect(creatineDay({ day: today, today, minute: 1200, goalG: null, takenG: 5 })).toBeUndefined();
  });
});

describe('tracking creatine', () => {
  it('shows nothing until they ask for it, and nothing again after it is turned off', async () => {
    expect((await eat()).creatine).toBeUndefined();
    expect((await view()).creatine).toBeUndefined();
    await track();
    expect((await eat()).creatine).toMatchObject({ goalG: 5, takenG: 0 });
    await track(null);
    expect((await eat()).creatine).toBeUndefined();
    expect((await view()).creatine).toBeUndefined();
  });

  it('reminds with every food log until it is logged, from the card or from the chat', async () => {
    await track();
    expect((await eat()).creatine?.reminder).toContain('not logged yet today');
    expect((await eat()).creatine?.reminder).toContain('not logged yet today');
    expect((await call(client, 'food_log_creatine', { day: today, grams: 5 })).data).toMatchObject({ creatine: { takenG: 5 } });
    expect((await eat()).creatine).toEqual({ day: today, goalG: 5, takenG: 5 });
    expect((await view()).creatine).toEqual({ day: today, goalG: 5, takenG: 5 });

    await call(client, 'log_body', { creatine_g: 0 }); // "I did not take it after all"
    expect((await eat()).creatine?.reminder).toBeDefined();
  });

  it('takes the day in as many doses as they like: 10 g in two goes, or uneven ones, from the views and the chat', async () => {
    await track(10);
    const tapped = async (grams: number) => ((await call(client, 'today_log_creatine', { grams })).data as unknown as { today: TodayView }).today.creatine;
    expect(await tapped(5)).toMatchObject({ goalG: 10, takenG: 5, reminder: expect.stringContaining('5 g of 10 g creatine logged today') as string });
    expect((await eat()).creatine?.reminder).toContain('5 g of 10 g'); // half is not all: the next food log still reminds
    expect(await tapped(5)).toEqual({ day: today, goalG: 10, takenG: 10 });

    await call(client, 'log_body', { creatine_g: 0 }); // the total can be corrected
    await call(client, 'log_body', { add_creatine_g: 3.5 });
    expect((await call(client, 'food_log_creatine', { day: today, grams: 4 })).data).toMatchObject({ creatine: { takenG: 7.5 } });
    expect((await call(client, 'log_body', { add_creatine_g: 4 })).data).toMatchObject({ logged: { creatineG: 11.5, creatineGoalG: 10 } }); // more than planned is what they took
    expect((await eat()).creatine).toEqual({ day: today, goalG: 10, takenG: 11.5 });
  });

  it('the amount field starts with a scoop, or with what is left', () => {
    const left = (goalG: number, takenG: number) => doseLeft({ day: today, goalG, takenG });
    expect([left(5, 0), left(3, 0), left(10, 0), left(10, 5), left(10, 7), left(10, 12)]).toEqual([5, 3, 5, 5, 3, 0]);
  });

  it('a meal logged for yesterday shows yesterday, without a reminder', async () => {
    await track();
    const y = addDays(today, -1);
    expect((await eat(y)).creatine).toEqual({ day: y, goalG: 5, takenG: 0 });
    await call(client, 'food_log_creatine', { day: y, grams: 5 });
    expect((await eat()).creatine?.takenG).toBe(0);
  });

  it('keeps the other numbers of the day and the other goals', async () => {
    await call(client, 'set_goals', { kcal: 2300, water_ml: 2500 });
    await call(client, 'log_body', { water_ml: 750, steps: 8200 });
    await track();
    await call(client, 'today_log_creatine', { grams: 5 });
    expect(await view()).toMatchObject({ waterMl: 750, steps: 8200, waterGoalMl: 2500, goals: { kcal: 2300 }, creatine: { takenG: 5 } });
    await call(client, 'log_body', { add_water_ml: 250 });
    expect(await view()).toMatchObject({ waterMl: 1000, creatine: { takenG: 5 } });
  });

  it('refuses an amount that must be a mistake, and the buttons for someone who does not track it', async () => {
    expect((await call(client, 'log_body', { creatine_g: 50 })).isError).toBe(true);
    expect((await call(client, 'log_body', { creatine_g: 5, add_creatine_g: 5 })).isError).toBe(true);
    expect((await call(client, 'set_goals', { creatine_g: 0 })).isError).toBe(true);
    await call(client, 'log_body', { creatine_g: 25 });
    expect((await call(client, 'log_body', { add_creatine_g: 10 })).text).toContain('more than 30 g');
    expect((await call(client, 'food_log_creatine', { day: today, grams: 1 })).text).toContain('not tracked');
    expect((await call(client, 'today_log_creatine', { grams: 1 })).text).toContain('not tracked');
    await track();
    expect((await call(client, 'food_log_creatine', { day: today, grams: 10 })).text).toContain('more than 30 g');
    expect((await call(client, 'today_log_creatine', { grams: -5 })).isError).toBe(true);
    expect((await view()).creatine?.takenG).toBe(25); // refused means nothing changed
  });

  it('logged without tracking, the reply offers to turn it on', async () => {
    expect((await call(client, 'log_body', { creatine_g: 5 })).data).toMatchObject({ logged: { creatineG: 5, creatineGoalG: null, note: expect.stringContaining('set_goals creatine_g') as string } });
  });

  it('belongs to one person, and is in the export', async () => {
    await track();
    await call(client, 'today_log_creatine', { grams: 5 });
    const bo = await connectAs(env, await signedInUser(env, 'bo@example.com'));
    expect((await eat(today, bo)).creatine).toBeUndefined();
    expect((await call(client, 'export_my_data')).text).toContain('"creatineG":5');
  });

  it('the chat app says it in one line', async () => {
    await track();
    expect(chatToday(await view())).toContain('Creatine (5 g) is not logged yet today');
    await call(client, 'today_log_creatine', { grams: 5 });
    expect(chatToday(await view())).toContain('Creatine: 5 g, logged.');
  });
});

describe('progress and the weekly review', () => {
  const monday = addDays(weekStart(today), -7); // last week, over whatever day it is
  const review = async () => ((await call(client, 'show_weekly_review', { week_start: monday })).data as unknown as { review: WeekReview }).review;
  const weigh = async (from: string, kg: number) => { for (let i = 0; i < 7; i += 1) await call(client, 'log_body', { day: addDays(from, i), weight_kg: kg }); };

  it('counts the days, and is left out for someone who never logged it', async () => {
    expect((await review()).habits.creatineDays).toBeUndefined();
    await track();
    for (const i of [0, 1, 3]) await call(client, 'log_body', { day: addDays(monday, i), creatine_g: i === 3 ? 3 : 5 });
    expect((await review()).habits.creatineDays).toBe(3);
    const p = (await call(client, 'get_progress', { days: 28 })).data as unknown as { dailyMetrics: { creatine: unknown } };
    expect(p.dailyMetrics.creatine).toMatchObject({ goalG: 5, daysLogged: 3, daysMet: 2, since: monday });
  });

  it('says a rise may be water in the first weeks, and not later or when the weight is steady', async () => {
    await weigh(addDays(monday, -7), 80);
    await weigh(monday, 81);
    const water = async () => (await review()).suggestions.filter((s) => s.includes('water weight'));
    expect(await water()).toEqual([]);
    await call(client, 'log_body', { day: addDays(monday, -2), creatine_g: 5 });
    await call(client, 'log_body', { day: monday, creatine_g: 5 });
    expect(await water()).toEqual([expect.stringMatching(/Creatine was first logged on .* \+1 kg may be water, not fat\./)]);
    await weigh(monday, 80);
    expect(await water()).toEqual([]);
    await weigh(monday, 81);
    await call(client, 'log_body', { day: addDays(monday, -60), creatine_g: 5 }); // they started long ago
    expect(await water()).toEqual([]);
  }, 30_000);
});
