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
const open = async (p: WorkoutPlan, tools: (name: string) => unknown, width = 390) => {
  const v = await openView(viewHtml, { content: [], structuredContent: { workout: p } }, { width, tools: (name) => tools(name) ?? { content: [], structuredContent: { workout: p } } });
  await v.frame.locator('[aria-roledescription="carousel"]').waitFor();
  return v;
};
const result = (structuredContent: unknown) => ({ content: [], structuredContent });

describe('adding in the workout player', () => {
  it('adds a set to a finished exercise, which opens it again', async () => {
    const more = plan();
    more.exercises[0]!.sets.push({ id: 'new', targetReps: 8, weightKg: 60, done: false });
    const v = await open(plan(), (name) => (name === 'add_set' ? result({ added: 'new', workout: more }) : null));
    await v.frame.locator('[data-key="prev"]').click(); // everything is done, so it opens on Finish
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
    await v.frame.locator('[data-key="add-exercise"]').first().click();
    await v.frame.locator('[data-key="add-query"]').fill('curl');
    await v.frame.locator('[data-key="add-query"]').press('Enter');
    await v.frame.getByRole('button', { name: /Barbell Curl/ }).click();
    await pwExpect(v.frame.getByText('3 of 4')).toBeVisible();
    await pwExpect(v.frame.getByRole('heading', { name: 'Barbell Curl' })).toBeVisible();
    expect(v.calls.find((c) => c.name === 'add_to_workout')?.args).toMatchObject({ workoutId: 'w1', exercise_id: 'ex:Barbell_Curl' });
  });

  it('keeps › on screen with a long workout name', async () => {
    const v = await open(plan({ name: 'Upper body hypertrophy day with a very long name indeed' }), () => null, 320);
    const box = (await v.frame.locator('[data-key="next"]').boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  });
});
