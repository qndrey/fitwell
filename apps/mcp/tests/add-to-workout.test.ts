import type { Client } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it } from 'vitest';
import type { WorkoutPlan } from '../src/workout/plan';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';

let client: Client;
beforeEach(async () => {
  const env = createTestEnv().env;
  client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
});

const start = async () => (await call(client, 'start_workout', { exercises: [{ id: 'ex:Barbell_Squat', sets: 2, reps: 5, weight_kg: 80, rest_sec: 120 }] })).data.workout as WorkoutPlan;
const planOf = (r: { data: Record<string, unknown> }) => r.data.workout as WorkoutPlan;
const ids = (p: WorkoutPlan) => p.exercises.flatMap((e) => e.sets.map((s) => s.id));

describe('adding to a workout in progress', () => {
  it('adds a set with the same target, at the weight last lifted', async () => {
    const plan = await start();
    const squat = plan.exercises[0]!;
    const working = squat.sets.filter((s) => !s.warmup);
    await call(client, 'log_set', { workoutId: plan.workoutId, setId: working[0]!.id, reps: 5, weightKg: 85 });
    const res = await call(client, 'add_set', { workoutId: plan.workoutId, exerciseId: squat.uid });
    const sets = planOf(res).exercises[0]!.sets.filter((s) => !s.warmup);
    expect(sets).toHaveLength(3);
    expect(sets[2]).toMatchObject({ id: res.data.added, targetReps: 5, weightKg: 85, done: false });
    expect(new Set(ids(planOf(res))).size).toBe(ids(planOf(res)).length);
    expect((await call(client, 'log_set', { workoutId: plan.workoutId, setId: sets[2]!.id, reps: 5, weightKg: 85 })).isError).toBe(false);
  });

  it('finds exercises and appends one, then a saved workout, with ids that stay unique', async () => {
    await call(client, 'save_workout_template', { name: 'Arms', exercises: [{ id: 'ex:Barbell_Curl', sets: 2, reps: 10, superset: 'a' }, { id: 'ex:Triceps_Pushdown', sets: 2, reps: 12, superset: 'a' }] });
    const plan = await start();
    const found = (await call(client, 'find_exercises_to_add', { workoutId: plan.workoutId, query: 'bench press' })).data as { exercises: { name: string }[]; templates: { id: string; name: string }[] };
    expect(found.exercises.length).toBeGreaterThan(0);
    expect(found.templates).toMatchObject([{ name: 'Arms' }]);

    const one = await call(client, 'add_to_workout', { workoutId: plan.workoutId, exercise_id: 'ex:Pullups' });
    expect(planOf(one).exercises.map((e) => e.id)).toEqual(['ex:Barbell_Squat', 'ex:Pullups']);
    expect(planOf(one).exercises[1]!.sets.map((s) => s.targetReps)).toEqual([10, 10, 10]);

    const two = await call(client, 'add_to_workout', { workoutId: plan.workoutId, template_id: found.templates[0]!.id });
    const after = planOf(two);
    expect(after.exercises.map((e) => e.id)).toEqual(['ex:Barbell_Squat', 'ex:Pullups', 'ex:Barbell_Curl', 'ex:Triceps_Pushdown']);
    expect(after.exercises[2]!.supersetId).toBeTruthy();
    expect(after.exercises[2]!.supersetId).toBe(after.exercises[3]!.supersetId);
    expect(new Set(after.exercises.map((e) => e.uid)).size).toBe(4);
    expect(new Set(ids(after)).size).toBe(ids(after).length);
  });

  it('takes back an addition while nothing of it is logged, and offers recent exercises before anything is typed', async () => {
    const plan = await start();
    const squat = plan.exercises[0]!;
    const set = await call(client, 'add_set', { workoutId: plan.workoutId, exerciseId: squat.uid });
    const before = planOf(set).exercises[0]!.sets.length;
    const undone = await call(client, 'remove_from_workout', { workoutId: plan.workoutId, exerciseIds: [squat.uid], setId: set.data.added });
    expect(planOf(undone).exercises[0]!.sets).toHaveLength(before - 1);

    const one = planOf(await call(client, 'add_to_workout', { workoutId: plan.workoutId, exercise_id: 'ex:Pullups' })).exercises[1]!;
    expect(planOf(await call(client, 'remove_from_workout', { workoutId: plan.workoutId, exerciseIds: [one.uid] })).exercises).toHaveLength(1);
    // The only exercise stays, and so does anything logged.
    expect((await call(client, 'remove_from_workout', { workoutId: plan.workoutId, exerciseIds: [squat.uid] })).isError).toBe(true);
    await call(client, 'log_set', { workoutId: plan.workoutId, setId: squat.sets[0]!.id, reps: 5, weightKg: 80 });
    expect((await call(client, 'remove_from_workout', { workoutId: plan.workoutId, exerciseIds: [squat.uid], setId: squat.sets[0]!.id })).isError).toBe(true);

    await call(client, 'log_past_workout', { day: new Date().toISOString().slice(0, 10), name: 'Arms', minutes: 30, exercises: [{ id: 'ex:Barbell_Curl', sets: [{ reps: 10, weight_kg: 20 }] }] });
    const found = (await call(client, 'find_exercises_to_add', { workoutId: plan.workoutId, query: '' })).data as { exercises: { id: string }[] };
    expect(found.exercises.map((e) => e.id)).toContain('ex:Barbell_Curl');
  });

  it('reorders exercises, a superset as one, and removes one with nothing logged', async () => {
    await call(client, 'save_workout_template', { name: 'Arms', exercises: [{ id: 'ex:Barbell_Curl', sets: 2, reps: 10, superset: 'a' }, { id: 'ex:Triceps_Pushdown', sets: 2, reps: 12, superset: 'a' }] });
    const plan = await start();
    const templates = (await call(client, 'find_exercises_to_add', { workoutId: plan.workoutId })).data.templates as { id: string }[];
    const full = planOf(await call(client, 'add_to_workout', { workoutId: plan.workoutId, template_id: templates[0]!.id }));
    const [squat, curl, push] = full.exercises;
    const moved = planOf(await call(client, 'move_exercise', { workoutId: plan.workoutId, exerciseId: push!.uid, by: -1 }));
    expect(moved.exercises.map((e) => e.uid)).toEqual([curl!.uid, push!.uid, squat!.uid]);
    expect((await call(client, 'move_exercise', { workoutId: plan.workoutId, exerciseId: curl!.uid, by: -1 })).isError).toBe(true);
    const far = planOf(await call(client, 'move_exercise', { workoutId: plan.workoutId, exerciseId: squat!.uid, by: -1 }));
    const back = planOf(await call(client, 'move_exercise', { workoutId: plan.workoutId, exerciseId: squat!.uid, by: 1 }));
    expect([far.exercises[0]!.uid, back.exercises.at(-1)!.uid]).toEqual([squat!.uid, squat!.uid]);
    const left = planOf(await call(client, 'remove_from_workout', { workoutId: plan.workoutId, exerciseIds: [push!.uid] }));
    expect(left.exercises.map((e) => [e.uid, e.supersetId])).toEqual([[curl!.uid, undefined], [squat!.uid, undefined]]);
  });

  it('refuses a finished workout and more than the limit', async () => {
    const plan = await start();
    for (let i = 0; i < 18; i++) await call(client, 'add_set', { workoutId: plan.workoutId, exerciseId: plan.exercises[0]!.uid });
    expect((await call(client, 'add_set', { workoutId: plan.workoutId, exerciseId: plan.exercises[0]!.uid })).isError).toBe(true);
    await call(client, 'finish_workout', { workoutId: plan.workoutId });
    expect((await call(client, 'add_to_workout', { workoutId: plan.workoutId, exercise_id: 'ex:Pullups' })).isError).toBe(true);
    expect((await call(client, 'add_set', { workoutId: plan.workoutId, exerciseId: plan.exercises[0]!.uid })).isError).toBe(true);
  });
});
