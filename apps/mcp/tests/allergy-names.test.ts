// Allergies are written in the person's own words ("peanuts") and foods have their own names ("peanut butter"). A check that only asks whether the food's
// name contains the person's exact word misses that, and with it the warning a person relies on. These cover the matcher and every place that uses it.
import { describe, expect, it } from 'vitest';
import { checkPlan, type PlannedItem } from '../src/planning/check';
import { mentionsTerm, termsIn } from '../src/safety/allergens';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

describe('a food name that mentions an allergy word', () => {
  it('matches the word as the person wrote it, and its singular and plural', () => {
    expect(mentionsTerm('Peanut butter', 'peanuts')).toBe(true);
    expect(mentionsTerm('Salted peanuts', 'peanuts')).toBe(true);
    expect(mentionsTerm('Salted peanuts', 'peanut')).toBe(true);
    expect(mentionsTerm('Tomato soup', 'tomatoes')).toBe(true);
    expect(mentionsTerm('Blueberry muffin', 'blueberries')).toBe(true);
    expect(mentionsTerm('Walnut bread', 'walnuts')).toBe(true);
    expect(mentionsTerm('Almond milk', 'almonds')).toBe(true);
    expect(mentionsTerm('  Peanut Butter ', ' PEANUTS ')).toBe(true);
  });

  it('keeps matching a word inside a longer word, as before: compound words in other languages depend on it', () => {
    expect(mentionsTerm('jordnøddesmør', 'jordnødde')).toBe(true);
    expect(mentionsTerm('Hazelnutella', 'hazelnut')).toBe(true);
    expect(mentionsTerm('Peanutbutter', 'peanuts')).toBe(true);
  });

  it('does not take a short singular for a piece of another word: egg is not eggplant, nut is not coconut', () => {
    expect(mentionsTerm('Eggplant parmigiana', 'eggs')).toBe(false);
    expect(mentionsTerm('Coconut milk', 'nuts')).toBe(false);
    expect(mentionsTerm('Doughnut', 'nuts')).toBe(false);
    expect(mentionsTerm('Scrambled egg', 'eggs')).toBe(true);
    expect(mentionsTerm('Mixed nuts', 'nuts')).toBe(true);
    expect(mentionsTerm('Nut butter', 'nuts')).toBe(true);
  });

  it('does not match what it should not', () => {
    expect(mentionsTerm('Rye bread', 'peanuts')).toBe(false);
    expect(mentionsTerm('Rice', 'peanuts')).toBe(false);
    expect(mentionsTerm('Anything', '')).toBe(false);
    expect(mentionsTerm('Anything', '   ')).toBe(false);
    expect(mentionsTerm('Glass of water', 'glass')).toBe(true);
    expect(mentionsTerm('Grass-fed beef', 'glass')).toBe(false);
  });

  it('lists the words it found', () => {
    expect(termsIn('Peanut butter on rye', ['peanuts', 'rye', 'shellfish'])).toEqual(['peanuts', 'rye']);
    expect(termsIn('Rice', ['peanuts'])).toEqual([]);
  });
});

async function person(allergies: string[]) {
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'ana@example.com');
  const client = await connectAs(env, user);
  await call(client, 'update_profile', { diet: { allergies } });
  return { env, client };
}

describe('where it is used', () => {
  it('logging a food says the allergy, for a plural allergy and a singular food, with no allergen data from the source', async () => {
    const { client } = await person(['peanuts']);
    const r = await call(client, 'log_food', { day: '2026-10-13', slot: 'lunch', items: [{ name: 'Peanut butter sandwich', grams: 95, estimate_per100g: { kcal: 340, protein: 13, carbs: 40, fat: 14 } }] });
    expect((r.data.allergyWarnings as string[]).join(' ')).toMatch(/ALLERGY: Peanut butter sandwich contains peanuts/);
    // A food that does not mention it is logged without a warning.
    const clean = await call(client, 'log_food', { day: '2026-10-13', slot: 'lunch', items: [{ name: 'Rye bread', grams: 60, estimate_per100g: { kcal: 250, protein: 8, carbs: 48, fat: 2 } }] });
    expect(clean.data.allergyWarnings).toBeUndefined();
  });

  it('a meal plan with such a food has an allergy problem to fix', () => {
    const item: PlannedItem = { day: '2026-10-13', slot: 'snacks', kind: 'food', name: 'Peanut butter on toast', grams: 80, kcal: 300, protein: 10, carbs: 30, fat: 15, ingredients: [] };
    const check = checkPlan(['2026-10-13'], [item], null, ['peanuts']);
    expect(check.warnings).toEqual([expect.objectContaining({ kind: 'allergy', item: 'Peanut butter on toast', matches: ['peanuts'] })]);
    expect(check.problems.join(' ')).toContain('ALLERGY');
    // Dislikes are matched the same way.
    const disliked = checkPlan(['2026-10-13'], [item], null, [], ['peanuts']);
    expect(disliked.warnings).toEqual([expect.objectContaining({ kind: 'dislike', matches: ['peanuts'] })]);
  });

  it('one tap does not log again a food that mentions an allergy', async () => {
    const { client } = await person([]);
    const logged = await call(client, 'log_food', { day: new Date().toISOString().slice(0, 10), items: [{ name: 'Peanut butter sandwich', grams: 95, estimate_per100g: { kcal: 340, protein: 13, carbs: 40, fat: 14 } }] });
    const entryId = (logged.data.logged as { id: string }[])[0]!.id;
    await call(client, 'update_profile', { diet: { allergies: ['peanuts'] } });
    const today = await call(client, 'get_today_data');
    expect(JSON.stringify((today.data as { today: { quickAdd: unknown[] } }).today.quickAdd)).not.toContain('Peanut');
    const tap = await call(client, 'today_quick_add', { entry_id: entryId });
    expect(tap.isError).toBe(true);
    expect(tap.text).toContain('matches an allergy');
  });
});
