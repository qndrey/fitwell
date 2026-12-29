// The sticker album of the dashboard: what is collected and when, and that nothing in it is the person's own weight.
import type { Client } from '@modelcontextprotocol/client';
import { expect as pwExpect } from 'playwright/test';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildAlbum } from '../src/analytics/album';
import type { Album } from '../src/analytics/albumTypes';
import type { StoredExercise } from '../src/data/workoutData';
import dashboardHtml from '../src/ui/generated/dashboard';
import { PLANET, THINGS } from '../ui/shared/liftedAs';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';
import { closeAll, launch, openView } from './support/viewHost';

type S = Partial<StoredExercise['sets'][number]>;
const ex = (sets: S[], o: Partial<StoredExercise> = {}) => ({ exerciseRef: 'ex:Barbell_Squat', exerciseName: 'Barbell Squat', sets: sets.map((s) => ({ type: 'working', done: true, ...s })), ...o }) as StoredExercise;
const on = (day: string, ...exercises: StoredExercise[]) => ({ day, exercises });

describe('buildAlbum', () => {
  it('keeps the day of every new high in a set and in a workout, and the total', () => {
    const a = buildAlbum([on('2026-10-01', ex([{ reps: 5, weightKg: 80 }, { reps: 5, weightKg: 100 }])), on('2026-10-03', ex([{ reps: 5, weightKg: 90 }])), on('2026-10-05', ex([{ reps: 3, weightKg: 110 }, { reps: 10, weightKg: 90 }]))], []);
    expect(a.setHighs).toEqual([{ day: '2026-10-01', kg: 100 }, { day: '2026-10-05', kg: 110 }]);
    expect(a.workoutHighs).toEqual([{ day: '2026-10-01', kg: 900 }, { day: '2026-10-05', kg: 1230 }]);
    expect(a.totalKg).toBe(2580);
    expect(a.workouts).toBe(3);
  });

  it('counts only weights that were lifted: no warm-ups, skipped or open sets, timed holds, nor bodyweight exercises', () => {
    const a = buildAlbum([on('2026-10-01', ex([{ reps: 5, weightKg: 200, type: 'warmup' }, { reps: 5, weightKg: 200, skipped: true }, { reps: 5, weightKg: 200, done: false }]), ex([{ reps: 5, weightKg: 200 }], { load: 'bodyweight' }), ex([{ reps: 60, weightKg: 200 }], { mode: 'time' }), ex([{ reps: 5, weightKg: 20 }]))], []);
    expect(a.setHighs).toEqual([{ day: '2026-10-01', kg: 20 }]);
    expect(a.totalKg).toBe(100);
  });

  it('knows the day a total or a number of workouts was reached, also when one workout passes two marks', () => {
    const many = Array.from({ length: 50 }, (_, i) => on(`2026-10-${String((i % 28) + 1).padStart(2, '0')}`, ex([{ reps: 10, weightKg: 100 }])));
    const a = buildAlbum(many, []);
    expect(a.workoutMarks.map((m) => m.count)).toEqual([10, 50]);
    expect(a.totalMarks).toEqual([{ day: '2026-10-10', kg: 10_000 }, { day: many[20]!.day, kg: 20_500 }, { day: many[40]!.day, kg: 41_000 }]);
    expect(buildAlbum([on('2026-10-01', ex([{ reps: 100, weightKg: 450 }]))], []).totalMarks.map((m) => m.kg)).toEqual([10_000, 20_500, 41_000]);
  });

  it('shows the highest milestone of each kind, on the first day it was reached', () => {
    const at = (kind: 'training_weeks' | 'logging_days', threshold: number, achievedAt: string) => ({ kind, threshold, achievedAt });
    expect(buildAlbum([], [at('logging_days', 7, '2026-10-07'), at('training_weeks', 3, '2026-10-20'), at('training_weeks', 7, '2026-12-01'), at('training_weeks', 7, '2026-11-20')]).milestones).toEqual([{ kind: 'training_weeks', threshold: 7, day: '2026-11-20' }, { kind: 'logging_days', threshold: 7, day: '2026-10-07' }]);
  });
});

describe('the Album card', () => {
  let client: Client;
  beforeAll(launch, 60_000);
  afterAll(closeAll);
  beforeEach(async () => {
    const env = createTestEnv().env;
    client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
  });
  const today = new Date().toISOString().slice(0, 10);
  const open = async (change: (a: Album) => Album = (a) => a) => {
    const data = (await call(client, 'show_dashboard', { days: 90 })).data as unknown as { progress: unknown; album: Album };
    const v = await openView(dashboardHtml, { content: [{ type: 'text', text: 'ok' }], structuredContent: { ...data, album: change(data.album) } });
    await v.frame.getByRole('button', { name: /^Album, / }).click();
    const card = v.frame.locator('section.pcard:not([inert])');
    await pwExpect(card.getByRole('heading', { name: 'Album' })).toBeAttached();
    return { v, card };
  };
  const names = (card: Awaited<ReturnType<typeof open>>['card'], shelf: string, which: '.todo' | '.halfway' | ':not(.todo):not(.halfway)') => card.locator('.shelf').filter({ has: card.page().frameLocator('#v').getByRole('heading', { name: shelf, exact: true }) }).locator(`li${which} strong`).allInnerTexts();

  it('has a sticker for every thing lifted, the name of the next one, and only an outline after that', async () => {
    await call(client, 'log_past_workout', { day: today, exercises: [{ id: 'ex:Barbell_Squat', sets: [1, 2, 3].map(() => ({ reps: 5, weight_kg: 105 })) }] });
    const { v, card } = await open();
    expect(await names(card, 'In one set', ':not(.todo):not(.halfway)')).toEqual(['Well-fed cat', 'Watermelon', 'Sack of potatoes', 'Standard poodle', 'Toilet', 'Fridge', 'Washing machine', 'Panda']);
    expect(await names(card, 'In one workout', ':not(.todo):not(.halfway)')).toEqual(['Motorbike', 'Piano', 'Small car', 'Cow', 'Hippo']);
    expect((await names(card, 'In one workout', '.todo')).map((t) => t.split(/[,\n]/)[0]!.replace('Not collected yet', '').trim())).toEqual(['Elephant', '?']); // 1,575 kg is less than half an elephant
    await pwExpect(card.locator('.shelf').filter({ hasText: 'All together' })).toContainText('Planet');
    await pwExpect(card).toContainText('0 % done. Keep going.');
    await pwExpect(card).toContainText('13 of 18');
    // It is about everything so far: no period to choose, and it is back on the next card.
    await pwExpect(v.frame.getByRole('button', { name: '90 days' })).toBeHidden();
    await v.frame.getByRole('button', { name: /^Weight, / }).click();
    await pwExpect(v.frame.getByRole('button', { name: '90 days' })).toBeVisible();
    await v.frame.getByRole('button', { name: /^Album, / }).click();
    await pwExpect(card.locator('.shelf').filter({ hasText: 'Milestones and firsts' })).toContainText('in one set');
    expect(await v.frame.locator('html').evaluate((e) => (e as unknown as { scrollWidth: number; clientWidth: number }).scrollWidth - (e as unknown as { clientWidth: number }).clientWidth)).toBe(0);
  }, 60_000);

  it('colours half of a thing at half its weight, and says what all of it takes', async () => {
    await call(client, 'log_past_workout', { day: today, exercises: [{ id: 'ex:Barbell_Squat', sets: [{ reps: 10, weight_kg: 14 }] }] });
    const { card } = await open();
    expect(await names(card, 'In one set', '.halfway')).toEqual(['Half a sack of potatoes', 'Half a standard poodle']);
    await pwExpect(card.locator('li.halfway').first()).toContainText('full: 25 kg');
    await pwExpect(card.locator('li.halfway').first().locator('img')).toHaveCount(2);
    expect(await names(card, 'In one workout', '.halfway')).toEqual(['Half a motorbike', 'Half a piano']);
    await pwExpect(card).toContainText('things lifted, and half of 4 more');
  }, 60_000);

  it('has a plan for somebody who has not lifted anything yet', async () => {
    const { card } = await open();
    await pwExpect(card).toContainText('The plan. Start with a cat.');
    await pwExpect(card.locator('.shelf')).toHaveCount(0);
  }, 60_000);

  it('leaves every tab wide enough to tap on a phone', async () => {
    const { v } = await open();
    const widths = await v.frame.locator('.strip.icons > .tab').evaluateAll((els) => els.map((e) => (e as unknown as { getBoundingClientRect(): { width: number } }).getBoundingClientRect().width));
    for (const w of widths) expect(w).toBeGreaterThanOrEqual(44);
  }, 60_000);

  it('never gives the planet away, whatever was lifted', async () => {
    const { card } = await open((a) => ({ ...a, workouts: 5000, totalKg: 9e9, setHighs: [{ day: today, kg: 500 }], workoutHighs: [{ day: today, kg: 50_000 }], totalMarks: [10_000, 20_500, 41_000, 100_000, 275_000, 550_000, 1_000_000].map((kg) => ({ day: today, kg })) }));
    await pwExpect(card).toContainText(`${THINGS.length} of ${THINGS.length + 1}`);
    expect(PLANET.kg).toBeGreaterThan(1e24);
    await pwExpect(card.locator('li.todo .thing')).toHaveCount(1);
  }, 60_000);
});
