// The creatine button as a person sees it, in the food card and in Today: the built views in a real Chromium.
import { expect as pwExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreatineDay } from '../src/analytics/creatineTypes';
import type { TodayView } from '../src/analytics/todayTypes';
import foodHtml from '../src/ui/generated/food';
import todayHtml from '../src/ui/generated/today';
import { closeAll, launch, openView } from './support/viewHost';

beforeAll(launch, 60_000);
afterAll(closeAll);

const day = '2027-01-05';
const open: CreatineDay = { day, goalG: 5, takenG: 0, reminder: 'Creatine (5 g) is not logged yet today.' };
const taken: CreatineDay = { day, goalG: 5, takenG: 5 };
const ok = (data: unknown) => ({ content: [{ type: 'text', text: 'ok' }], structuredContent: data });
const meal = (creatine?: CreatineDay) => ok({ day, logged: [{ id: 'a', slot: 'dinner', food: 'Oats', grams: 80, kcal: 298, protein: 10, carbs: 50, fat: 5 }], totals: { kcal: 298, protein: 10, carbs: 50, fat: 5 }, extras: {}, goals: { kcal: 2300, proteinG: 150, carbsG: null, fatG: null }, ...(creatine ? { creatine } : {}) });
const button = { name: 'Log this creatine' };
const field = 'Grams of creatine taken';

describe('creatine in the food card', () => {
  it('one tap logs it for that day and the reminder goes', async () => {
    const v = await openView(foodHtml, meal(open), { tools: () => ok({ creatine: taken }) });
    await pwExpect(v.frame.getByText('Not logged yet today')).toBeVisible();
    await v.frame.getByRole('button', button).click();
    await pwExpect(v.frame.getByText('✓ Taken')).toBeVisible();
    await pwExpect(v.frame.getByRole('button', button)).toHaveCount(0);
    await pwExpect(v.frame.getByText('Not logged yet today')).toHaveCount(0);
    expect(v.calls).toEqual([{ name: 'food_log_creatine', args: { day, grams: 5 } }]);
  }, 60_000);

  it('says so in the evening, and shows what is missing after a part of it', async () => {
    const v = await openView(foodHtml, meal({ ...open, evening: true }));
    await pwExpect(v.frame.getByText("Not logged yet, and it's evening")).toBeVisible();
    const part = await openView(foodHtml, meal({ ...open, takenG: 3 }));
    await pwExpect(part.frame.getByText('3 g of 5 g so far')).toBeVisible();
    await pwExpect(part.frame.getByLabel(field)).toHaveValue('2');
  }, 60_000);

  it('10 g in two goes: each tap logs the amount in the field, and any amount can be typed', async () => {
    let takenG = 0;
    const ten = (): CreatineDay => ({ day, goalG: 10, takenG, ...(takenG < 10 ? { reminder: 'x' } : {}) });
    const v = await openView(foodHtml, meal(ten()), { tools: (_, args) => { takenG += args.grams as number; return ok({ creatine: ten() }); } });
    await pwExpect(v.frame.getByLabel(field)).toHaveValue('5');
    await v.frame.getByLabel(field).fill('4');
    await v.frame.getByRole('button', button).click();
    await pwExpect(v.frame.getByText('4 g of 10 g so far')).toBeVisible();
    await pwExpect(v.frame.getByLabel(field)).toHaveValue('5');
    await v.frame.getByLabel(field).fill('6');
    await v.frame.getByLabel(field).press('Enter');
    await pwExpect(v.frame.getByText('✓ Taken')).toBeVisible();
    expect(v.calls.map((c) => c.args)).toEqual([{ day, grams: 4 }, { day, grams: 6 }]);
  }, 60_000);

  it('an empty or silly amount logs nothing', async () => {
    const v = await openView(foodHtml, meal(open));
    for (const x of ['', '0', '500']) {
      await v.frame.getByLabel(field).fill(x);
      await v.frame.getByRole('button', button).click();
    }
    expect(v.calls).toEqual([]);
  }, 60_000);

  it('a refusal is said, what was typed and the button stay; nothing is there for someone who does not track it', async () => {
    const v = await openView(foodHtml, meal(open), { tools: () => ({ content: [{ type: 'text', text: 'That would be more than 30 g.' }], isError: true }) });
    await v.frame.getByLabel(field).fill('7.5');
    await v.frame.getByRole('button', button).click();
    await pwExpect(v.frame.getByRole('alert')).toHaveText('That would be more than 30 g.');
    await pwExpect(v.frame.getByLabel(field)).toHaveValue('7.5');
    await pwExpect(v.frame.getByRole('button', button)).toBeEnabled();
    const none = await openView(foodHtml, meal());
    await pwExpect(none.frame.getByRole('heading', { name: 'Meal logged' })).toBeVisible();
    await pwExpect(none.frame.getByText('Creatine')).toHaveCount(0);
  }, 60_000);
});

describe('creatine in Today', () => {
  it('one tap logs it and shows the fresh day', async () => {
    const t: TodayView = { day, slot: 'dinner', goals: { kcal: 2300, proteinG: 150 }, eaten: { kcal: 1480, protein: 92, carbs: 160, fat: 48 }, remaining: { kcal: 820, protein: 58 }, planned: [], quickAdd: [], waterMl: 0, waterGoalMl: null, steps: null, creatine: open, training: { doneToday: [], suggested: null } };
    const v = await openView(todayHtml, ok({ today: t }), { tools: () => ok({ today: { ...t, creatine: taken } }) });
    await v.frame.getByRole('button', button).click();
    await pwExpect(v.frame.getByText('✓ Taken')).toBeVisible();
    expect(v.calls).toEqual([{ name: 'today_log_creatine', args: { grams: 5 } }]);
  }, 60_000);
});
