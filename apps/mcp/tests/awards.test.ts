// The silly award of the review: fixed rules, only true things, never about calories, weight or a day without training.
import type { Client } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { possibleAwards, sillyAward, type AwardInput } from '../src/analytics/awards';
import type { WeekReview } from '../src/analytics/reviewTypes';
import { addDays, mondayOf } from '../ui/review/copy';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

const MON = '2026-12-21';
const input = (o: Partial<AwardInput> = {}): AwardInput => ({ weekStart: MON, period: 'week', foods: [], workouts: [], ...o });
const at = (h: number, m = 0) => h * 60 + m;
const w = (day: string, o: Partial<AwardInput['workouts'][number]> = {}) => ({ day, sets: [], ...o });
const titles = (i: AwardInput) => possibleAwards(i).map((a) => a.title);

describe('what can win', () => {
  it('nothing in an empty week', () => {
    expect(possibleAwards(input())).toEqual([]);
    expect(sillyAward(input())).toBeNull();
  });

  it('an early start before seven, the earliest one, with the weekday and the time', () => {
    expect(possibleAwards(input({ workouts: [w('2026-12-22', { at: at(6, 40) }), w('2026-12-24', { at: at(6, 5) }), w('2026-12-26', { at: at(9) })] }))).toEqual([{ title: 'Bravest hour', detail: 'Thursday, 06:05', remark: 'Even the kettlebell was asleep.' }]);
    expect(titles(input({ workouts: [w(MON, { at: at(7) })] }))).toEqual([]);
  });

  it('a late one from nine in the evening; after midnight counts as later still', () => {
    expect(possibleAwards(input({ workouts: [w(MON, { at: at(21, 40) })] }))[0]).toMatchObject({ title: 'Night shift', detail: 'Monday, 21:40' });
    expect(possibleAwards(input({ workouts: [w(MON, { at: at(23, 10) }), w('2026-12-23', { at: at(0, 20) })] }))[0]).toMatchObject({ detail: 'Wednesday, 00:20' });
    expect(titles(input({ workouts: [w(MON, { at: at(20, 59) })] }))).toEqual([]);
  });

  it('a long stay from 75 minutes, but not a workout somebody forgot to finish', () => {
    expect(possibleAwards(input({ workouts: [w('2026-12-25', { at: at(12), minutes: 92 })] }))[0]).toMatchObject({ title: 'Longest stay', detail: 'Friday, 92 min' });
    expect(titles(input({ workouts: [w(MON, { at: at(12), minutes: 74 }), w(MON, { at: at(12), minutes: 700 })] }))).toEqual([]);
  });

  it('a food logged four times or more, twelve in a month, and never a drink or a supplement', () => {
    expect(possibleAwards(input({ foods: [{ name: 'Skyr, 0.2% fat', times: 6 }] }))).toEqual([{ title: 'Most loyal food', detail: 'Skyr, 6 times', remark: 'Always there for you.' }]);
    expect(titles(input({ foods: [{ name: 'Beer, lager', times: 9 }, { name: 'Vitamin D supplement', times: 7 }, { name: 'Banana', times: 3 }] }))).toEqual([]);
    expect(titles(input({ period: 'month', foods: [{ name: 'Oats', times: 11 }] }))).toEqual([]);
    expect(titles(input({ period: 'month', foods: [{ name: 'Oats', times: 12 }] }))).toEqual(['Most loyal food']);
    expect(titles(input({ foods: [{ name: 'Ginger cookies', times: 4 }] }))).toEqual(['Most loyal food']); // "gin" only as a word
  });

  it('an exercise with six working sets or more in the week, added up over its workouts', () => {
    const sets = (n: number) => [{ exercise: 'Barbell Squat', count: n }];
    expect(possibleAwards(input({ workouts: [w(MON, { sets: sets(3) }), w('2026-12-23', { sets: sets(3) })] }))).toEqual([{ title: 'Teacher’s pet', detail: 'Barbell Squat, 6 sets', remark: 'The other exercises have noticed.' }]);
    expect(titles(input({ workouts: [w(MON, { sets: sets(5) })] }))).toEqual([]);
  });
});

describe('which one is given', () => {
  const both = { foods: [{ name: 'Skyr', times: 6 }], workouts: [w(MON, { sets: [{ exercise: 'Barbell Squat', count: 9 }] })] };
  it('is the same every time, and another kind the week after', () => {
    const one = sillyAward(input(both))!;
    expect(sillyAward(input(both))).toEqual(one);
    expect(sillyAward(input({ ...both, weekStart: '2026-12-28' }))!.title).not.toBe(one.title);
  });
});

describe('back after a break, on the finish card', () => {
  it('is said after two weeks or more without a workout of any kind, not before, and not for the very first', async () => {
    const env = createTestEnv().env;
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
    const done = async (day: string) => (await call(client, 'log_past_workout', { day, exercises: [{ id: 'ex:Barbell_Squat', sets: [{ reps: 5, weight_kg: 60 }] }] })).data as { first?: boolean; back?: boolean };
    expect(await done('2026-10-01')).toMatchObject({ first: true });
    expect((await done('2026-10-14')).back).toBeUndefined(); // 13 days
    const back = await done('2026-10-28'); // 14 days
    expect(back.back).toBe(true);
    expect(back.first).toBeUndefined();
    await call(client, 'log_cardio', { activity_id: 'act:run-10', duration_min: 20, day: '2026-11-05' });
    expect((await done('2026-11-15')).back).toBeUndefined(); // the run counts
  });
});

describe('in the review', () => {
  let client: Client;
  const today = new Date().toISOString().slice(0, 10);
  const lastMonday = addDays(mondayOf(today), -7);
  beforeEach(async () => {
    const env = createTestEnv().env;
    client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
  });
  const review = async (args: Record<string, unknown>) => ((await call(client, 'show_weekly_review', args)).data as unknown as { review: WeekReview }).review;

  it('is there for a finished week that earned one, with the short name of the food', async () => {
    for (let i = 0; i < 5; i++) await call(client, 'log_food', { day: addDays(lastMonday, i), items: [{ food_id: 'frida:59', grams: 80 }] });
    expect((await review({ week_start: lastMonday })).award).toMatchObject({ title: 'Most loyal food', detail: 'Oats, 5 times' });
  });

  it('is not there while the week is running, nor for a week without anything', async () => {
    await call(client, 'log_food', { day: today, items: [1, 2, 3, 4, 5].map(() => ({ food_id: 'frida:59', grams: 80 })) });
    expect((await review({ week_start: addDays(lastMonday, -7) })).award).toBeUndefined();
    const running = await review({ week_start: mondayOf(today) });
    if (running.inProgress) expect(running.award).toBeUndefined();
  });

  it('names the exercise with the most working sets', async () => {
    for (const d of [0, 2]) await call(client, 'log_past_workout', { day: addDays(lastMonday, d), exercises: [{ id: 'ex:Barbell_Squat', sets: [1, 2, 3, 4].map(() => ({ reps: 5, weight_kg: 80 })) }, { id: 'ex:Pullups', sets: [{ reps: 5 }] }] });
    expect((await review({ week_start: lastMonday })).award).toEqual({ title: 'Teacher’s pet', detail: 'Barbell Squat, 8 sets', remark: 'The other exercises have noticed.' });
  });

  it('gives no hour to a workout that was logged later: its time is not known', async () => {
    await call(client, 'log_past_workout', { day: addDays(lastMonday, 1), minutes: 95, exercises: [{ id: 'ex:Barbell_Squat', sets: [{ reps: 5, weight_kg: 80 }] }] });
    expect((await review({ week_start: lastMonday })).award).toBeUndefined();
  });
});
