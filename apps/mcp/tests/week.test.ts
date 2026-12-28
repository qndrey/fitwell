import { addDays, weekStart } from '@fitwell/core/domain/dates';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expect as pwExpect } from 'playwright/test';
import type { WeekData } from '../src/analytics/weekTypes';
import viewHtml from '../src/ui/generated/week';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';
import { closeAll, launch, openView } from './support/viewHost';

beforeAll(launch);
afterAll(closeAll);

const monday = weekStart(new Date().toISOString().slice(0, 10));

async function seeded() {
  const env = createTestEnv().env;
  const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
  await call(client, 'save_workout_template', { name: 'Push day', exercises: [{ id: 'ex:Barbell_Bench_Press_-_Medium_Grip', sets: 3, reps: 8 }] });
  await call(client, 'save_workout_template', { name: 'Leg day', exercises: [{ id: 'ex:Barbell_Squat', sets: 3, reps: 5 }] });
  await call(client, 'create_program', { name: 'Strength block', weeks: 4, days: [{ template_name: 'Push day' }, { template_name: 'Leg day' }] });
  const found = (await call(client, 'search_foods', { query: 'oats' })).data as { results?: { id: string }[]; foods?: { id: string }[] };
  const oats = (found.results ?? found.foods)![0]!.id;
  await call(client, 'save_recipe', { name: 'Overnight oats with a rather long name for breakfast', servings: 2, ingredients: [{ food_id: oats, grams: 120 }] });
  const recipe = (await call(client, 'get_recipes')).data.recipes as { id: string }[];
  const saved = await call(client, 'save_meal_plan', { week_start: monday, items: [0, 1, 2].map((i) => ({ day: addDays(monday, i), slot: 'breakfast', recipe_id: recipe[0]!.id, servings: 1 })) });
  expect(saved.isError, saved.text).toBe(false);
  return client;
}

describe('the week view', () => {
  it('holds the program, the meals with what to batch-cook, and the shopping list', async () => {
    const client = await seeded();
    const res = await call(client, 'show_week');
    expect(res.isError, res.text).toBe(false);
    const week = res.data.week as WeekData;
    expect(week.weekStart).toBe(monday);
    expect(week.training.program?.sessions.map((s) => [s.label, s.status])).toEqual([['Day A', 'next'], ['Day B', 'later']]);
    expect(week.batch).toMatchObject([{ servings: 3 }]);
    expect(week.shopping?.itemCount).toBe(1);

    const v = await openView(viewHtml, { content: [], structuredContent: { week } }, { width: 320, scale: 2 });
    const shot = async (name: string) => process.env.OUT && (await v.page.screenshot({ path: `${process.env.OUT}/week-${name}.png`, clip: { x: 0, y: 0, width: 320, height: 620 } }));
    await pwExpect(v.frame.getByText('Strength block · week 1 of 4')).toBeVisible();
    await shot('training');
    await v.frame.getByRole('button', { name: 'Meals' }).click();
    await pwExpect(v.frame.getByText('Meal prep: cook once')).toBeVisible();
    await shot('meals');
    await v.frame.getByRole('button', { name: 'Shopping' }).click();
    await v.frame.getByRole('checkbox').click();
    await pwExpect(v.frame.getByText('All done')).toBeVisible();
    await shot('shopping');
    await expect.poll(() => v.calls.find((c) => c.name === 'set_grocery_checked')?.args).toMatchObject({ week_start: monday, checked: true });
  });

  it('rounds the servings to cook, names a disliked food once with its days, and keeps the warning colour for allergies', async () => {
    const env = createTestEnv().env;
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
    const food = async (query: string) => ((await call(client, 'search_foods', { query })).data as { foods: { id: string; name: string }[] }).foods[0]!;
    const [oats, rye] = [await food('oats'), await food('rye bread')];
    await call(client, 'save_recipe', { name: 'Porridge', servings: 1, ingredients: [{ food_id: oats.id, grams: 80 }] });
    const recipe = ((await call(client, 'get_recipes')).data.recipes as { id: string }[])[0]!;
    // Three times 1.2 servings adds up to 3.5999999999999996.
    const saved = await call(client, 'save_meal_plan', { week_start: monday, items: [...[0, 1, 2].map((i) => ({ day: addDays(monday, i), slot: 'breakfast', recipe_id: recipe.id, servings: 1.2 })), { day: addDays(monday, 6), slot: 'lunch', food_id: rye.id, grams: 100 }] });
    expect(saved.isError, saved.text).toBe(false);
    await call(client, 'update_profile', { diet: { dislikes: ['oats'], allergies: ['rye'] } });

    const week = (await call(client, 'show_week')).data.week as WeekData;
    expect(week.batch).toMatchObject([{ recipe: 'Porridge', servings: 3.6 }]);
    expect(week.meals!.warnings).toEqual([`ALLERGY: ${rye.name} (Sun lunch) contains rye.`, 'Disliked food: Porridge (Mon, Tue, Wed breakfast) contains oats.']);

    const v = await openView(viewHtml, { content: [], structuredContent: { week } }, { width: 390 });
    await v.frame.getByRole('button', { name: 'Meals' }).click();
    await pwExpect(v.frame.getByText('Porridge · 3.6 servings')).toBeVisible();
    await pwExpect(v.frame.getByRole('alert')).toHaveCount(1);
    await pwExpect(v.frame.getByRole('alert')).toContainText('ALLERGY');
    const dislike = v.frame.getByText(/^Disliked food: Porridge/);
    await pwExpect(dislike).toHaveCount(1);
    await pwExpect(dislike).toHaveClass(/muted/);
  });

  it('says what is missing for an empty week', async () => {
    const env = createTestEnv().env;
    const client = await connectAs(env, await signedInUser(env, 'bo@example.com'));
    const week = (await call(client, 'show_week')).data.week as WeekData;
    expect(week).toMatchObject({ meals: null, shopping: null, training: { program: null, saved: [], done: [] } });
  });
});
