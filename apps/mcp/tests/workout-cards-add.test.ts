// The player's additions: one more set, an exercise from the library, and a long name that must not push › off the screen.
import { expect as pwExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import viewHtml from '../src/ui/generated/workout';
import type { PlannedExercise, WorkoutPlan } from '../src/workout/plan';
import { closeAll, launch, openView } from './support/viewHost';

beforeAll(launch);
afterAll(closeAll);

const ex = (uid: string, name: string, done = false): PlannedExercise => ({ uid, id: 'ex:x', name, equipment: 'barbell', restSec: 0, bodyweight: false, sets: [{ id: `s${uid}`, targetReps: 8, weightKg: 60, done, ...(done ? { reps: 8 } : {}) }] });
const plan = (o: Partial<WorkoutPlan> = {}): WorkoutPlan => ({ workoutId: 'w1', name: 'Full body', startedAt: Date.now(), finished: false, cardio: [], exercises: [ex('e1', 'Squat', true)], ...o });
const open = async (p: WorkoutPlan, tools: (name: string) => unknown, width = 390, hostContext: Record<string, unknown> = {}) => {
  const v = await openView(viewHtml, { content: [], structuredContent: { workout: p } }, { width, hostContext, tools: (name) => tools(name) ?? { content: [], structuredContent: { workout: p } } });
  await v.frame.locator('[aria-roledescription="carousel"]').waitFor();
  return v;
};
const result = (structuredContent: unknown) => ({ content: [], structuredContent });

describe('adding in the workout player', () => {
  it('adds a set to a finished exercise, which opens it again', async () => {
    const more = plan();
    more.exercises[0]!.sets.push({ id: 'new', targetReps: 8, weightKg: 60, done: false });
    const v = await open(plan(), (name) => (name === 'add_set' ? result({ added: 'new', workout: more }) : null));
    await v.frame.locator('[data-key="next"]').click(); // everything is done, so it opens on the first card
    await v.frame.getByRole('button', { name: 'Edit exercise' }).click();
    await v.frame.locator('[data-key="add-set"]').click();
    await pwExpect(v.frame.getByRole('button', { name: 'Log set' })).toBeVisible();
    await pwExpect(v.frame.getByText('Set 2 of 2 · target 8 reps')).toBeVisible();
    expect(v.calls.find((c) => c.name === 'add_set')?.args).toMatchObject({ workoutId: 'w1', exerciseId: 'e1' });
  });

  it('searches and appends an exercise, then shows its card', async () => {
    const more = plan({ exercises: [ex('e1', 'Squat', true), ex('e2', 'Barbell Curl')] });
    const v = await open(plan(), (name) =>
      name === 'find_exercises_to_add' ? result({ exercises: [{ id: 'ex:Barbell_Curl', name: 'Barbell Curl', equipment: 'barbell' }], templates: [] }) : name === 'add_to_workout' ? result({ added: ['e2'], workout: more }) : null,
    );
    await v.frame.getByRole('button', { name: 'Edit workout' }).click();
    await v.frame.locator('[data-key="add-exercise"]').first().click();
    await v.frame.locator('[data-key="add-query"]').fill('curl');
    await v.frame.locator('[data-key="add-query"]').press('Enter');
    await v.frame.getByRole('button', { name: /Barbell Curl/ }).click();
    await pwExpect(v.frame.getByText('3 of 3')).toBeVisible();
    await pwExpect(v.frame.getByRole('heading', { name: 'Barbell Curl' })).toBeVisible();
    expect(v.calls.find((c) => c.name === 'add_to_workout')?.args).toMatchObject({ workoutId: 'w1', exercise_id: 'ex:Barbell_Curl' });
  });

  it('reorders and removes from the overview, and closes the add panel with Cancel', async () => {
    const start = plan({ exercises: [ex('e1', 'Squat'), ex('e2', 'Barbell Curl')] });
    const swapped = plan({ exercises: [start.exercises[1]!, start.exercises[0]!] });
    const one = plan({ exercises: [start.exercises[0]!] });
    const v = await open(start, (name) => (name === 'move_exercise' ? result({ workout: swapped }) : name === 'remove_from_workout' ? result({ workout: one }) : name === 'find_exercises_to_add' ? result({ exercises: [], templates: [] }) : null));
    await v.frame.getByRole('button', { name: 'Edit workout' }).click();
    await v.frame.locator('[data-key="add-exercise"]:visible').first().click();
    await v.frame.getByRole('button', { name: 'Cancel' }).click();
    await pwExpect(v.frame.locator('.addbox')).toHaveCount(0);
    await v.frame.getByRole('button', { name: 'Move Barbell Curl up' }).click();
    await pwExpect(v.frame.locator('.ovrow .name').first()).toHaveText('Barbell Curl');
    await v.frame.locator('ol.list').getByRole('button', { name: 'Remove Barbell Curl', exact: true }).click();
    await v.frame.locator('ol.list').getByRole('button', { name: 'Remove Barbell Curl: tap again' }).click();
    await pwExpect(v.frame.locator('.ovrow .name')).toHaveText(['Squat']);
    await pwExpect(v.frame.locator('.counter')).toHaveText('1 of 2');
    expect(v.calls.filter((c) => /move_exercise|remove_from/.test(c.name)).map((c) => c.args)).toEqual([{ workoutId: 'w1', exerciseId: 'e2', by: -1 }, { workoutId: 'w1', exerciseIds: ['e2'] }]);
  });

  it('drags an exercise by its handle to another place', async () => {
    const start = plan({ exercises: [ex('e1', 'Squat'), ex('e2', 'Barbell Curl'), ex('e3', 'Dips')] });
    const moved = plan({ exercises: [start.exercises[1]!, start.exercises[2]!, start.exercises[0]!] });
    const v = await open(start, (name) => (name === 'move_exercise' ? result({ workout: moved }) : null));
    await v.frame.getByRole('button', { name: 'Edit workout' }).click();
    const from = (await v.frame.locator('[data-drag="e1"]').boundingBox())!;
    const last = (await v.frame.locator('li[data-ex="e3"]').boundingBox())!;
    await v.page.mouse.move(from.x + 10, from.y + 10);
    await v.page.mouse.down();
    await v.page.mouse.move(from.x + 10, last.y + last.height + 10, { steps: 8 });
    await v.page.mouse.up();
    await pwExpect(v.frame.locator('.ovrow .name')).toHaveText(['Barbell Curl', 'Dips', 'Squat']);
    expect(v.calls.find((c) => c.name === 'move_exercise')?.args).toEqual({ workoutId: 'w1', exerciseId: 'e1', by: 2 });
  });

  it('goes full screen to reorder on a phone, where a swipe would scroll the chat, and back when done', async () => {
    const v = await open(plan({ exercises: [ex('e1', 'Squat'), ex('e2', 'Dips')] }), () => null, 390, { platform: 'mobile', availableDisplayModes: ['inline', 'fullscreen'] });
    await v.frame.getByRole('button', { name: 'Edit workout' }).click();
    await pwExpect(v.frame.locator('[data-drag]')).toHaveCount(2);
    await v.frame.getByRole('button', { name: 'Done editing' }).click();
    await expect.poll(() => v.displayRequests).toEqual(['fullscreen', 'inline']);
  });

  it('shows no drag handle on a phone that offers no full screen; the arrows stay', async () => {
    const v = await open(plan({ exercises: [ex('e1', 'Squat'), ex('e2', 'Dips')] }), () => null, 390, { platform: 'mobile' });
    await v.frame.getByRole('button', { name: 'Edit workout' }).click();
    await pwExpect(v.frame.getByRole('button', { name: 'Move Dips up' })).toBeVisible();
    await pwExpect(v.frame.locator('[data-drag]')).toHaveCount(0);
  });

  it('keeps › on screen with a long workout name', async () => {
    const v = await open(plan({ name: 'Upper body hypertrophy day with a very long name indeed' }), () => null, 320);
    const box = (await v.frame.locator('[data-key="next"]').boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  });
});
