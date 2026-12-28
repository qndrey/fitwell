// The workout in the Telegram Mini App: /workout lists what can be started as buttons, the address says which workout, and the page can reach exactly the
// tools the player calls on the person's own workout. (The page itself, in a real browser, is in tests/miniapp-browser.test.ts.)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isMiniAppView, MINI_APP_TOOLS, MINI_APP_VIEWS, workoutStartArgs, workoutStartQuery } from '../src/app/views';
import { MAX_TEMPLATE_BUTTONS, parsePlain, runPlain } from '../src/channels/plain';
import { renderReply, viewLabel, viewUrl } from '../src/channels/telegram/render';
import { HELP, HELP_NO_AI } from '../src/channels/telegram/webhook';
import { toolboxFor } from '../src/coach/tools';
import { cachedOff } from '../src/data/offCache';
import { WORKOUT_VIEW_URI } from '../src/workout/plan';
import { createTestEnv } from './support/env';
import { call, connectAs, offlineOff, signedInUser } from './support/mcp';

const BENCH = 'ex:Barbell_Bench_Press_-_Medium_Grip';
const SQUAT = 'ex:Barbell_Squat';
const ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const URL_ = 'https://mcp.fitwell.test';

describe('which workout an address starts', () => {
  const q = (s: string) => workoutStartArgs(new URLSearchParams(s));

  it('is a saved workout, a coach\'s assignment or the program\'s next session, and nothing else', () => {
    expect(q(`template=${ID}`)).toEqual({ template_id: ID });
    expect(q(`assignment=${ID}`)).toEqual({ assignment_id: ID });
    expect(q('program=1')).toEqual({ program: true });
    expect(q(`template=${ID.toUpperCase()}`)).toEqual({ template_id: ID.toUpperCase() });
  });

  it('sends nothing on from an address that names no workout or a malformed id', () => {
    expect(q('')).toBeNull();
    expect(q('program=0')).toBeNull();
    expect(q('program=true')).toBeNull();
    expect(q('template=nonsense')).toBeNull();
    expect(q(`template=${ID};drop`)).toBeNull();
    expect(q(`template=${ID}&program=1`)).toEqual({ template_id: ID });
    // Nothing else in the address reaches the tool: no name, no exercises.
    expect(q(`template=${ID}&exercises=[]&name=x`)).toEqual({ template_id: ID });
  });

  it('is written into the address and read back the same', () => {
    for (const start of [{ template: ID }, { assignment: ID }, { program: true as const }]) {
      const back = workoutStartArgs(new URLSearchParams(workoutStartQuery(start)));
      expect(back).not.toBeNull();
    }
    expect(viewUrl(URL_, { view: 'workout', start: { template: ID } })).toBe(`${URL_}/app/view?v=workout&template=${ID}`);
    expect(viewUrl(URL_, { view: 'workout', start: { program: true } })).toBe(`${URL_}/app/view?v=workout&program=1`);
    expect(viewUrl(URL_, { view: 'today' })).toBe(`${URL_}/app/view?v=today`);
  });
});

describe('what the page can reach for a workout', () => {
  it('is the tools the player calls, and the one that starts it', () => {
    expect(MINI_APP_VIEWS.workout.tool).toBe('start_workout');
    expect([...MINI_APP_VIEWS.workout.tools].sort()).toEqual(['add_set', 'add_to_workout', 'find_exercises_to_add', 'finish_workout', 'get_exercise_guide', 'get_substitutes', 'get_workout', 'log_cardio_block', 'log_set', 'move_exercise', 'remove_from_workout', 'set_exercise_note', 'set_rest', 'swap_exercise']);
    for (const t of ['start_workout', ...MINI_APP_VIEWS.workout.tools]) expect(MINI_APP_TOOLS.has(t), t).toBe(true);
    // Still nothing that deletes, shares, sends or exports.
    for (const t of ['delete_item', 'delete_my_account', 'send_to_friend', 'export_my_data', 'edit_workout_set', 'log_past_workout', 'save_workout_template', 'assign_workout']) expect(MINI_APP_TOOLS.has(t), t).toBe(false);
    expect(MINI_APP_VIEWS.workout.uri).toBe(WORKOUT_VIEW_URI);
  });

  it('covers every server tool the player calls, so a tool added to the player cannot be left out here', () => {
    const source = readFileSync('ui/workout/main.ts', 'utf8');
    const called = new Set([...source.matchAll(/\bcall\('([a-z_]+)'/g), ...source.matchAll(/callServerTool\(\{\s*name: '([a-z_]+)'/g)].map((m) => m[1]!));
    expect(called.size).toBeGreaterThanOrEqual(9);
    for (const t of called) expect(MINI_APP_VIEWS.workout.tools, t).toContain(t);
  });

  it('is a view the page knows, and not one the coach can offer', async () => {
    expect(isMiniAppView('workout')).toBe(true);
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'ana@example.com');
    const box = await toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: URL_, user, deleteAccount: async () => {} }, { views: true });
    const open = box.tools.find((t) => t.name === 'open_view')!;
    expect((open.inputSchema as { properties: { view: { enum: string[] } } }).properties.view.enum).not.toContain('workout');
    const r = await box.run('open_view', { view: 'workout' });
    expect(r.isError).toBe(true);
    expect(box.takeViews()).toEqual([]);
    await box.close();
  });
});

describe('/workout', () => {
  it('is recognised as exactly that command', () => {
    expect(parsePlain('/workout')).toEqual({ kind: 'workout' });
    expect(parsePlain('/workouts')).toEqual({ kind: 'workout' });
    expect(parsePlain('/workout@fitwell_coach_bot')).toEqual({ kind: 'workout' });
    expect(parsePlain('/workout now')).toBeNull();
    expect(parsePlain('workout')).toBeNull();
    expect(parsePlain('start my workout')).toBeNull();
  });

  it('is in what the bot says it can do', () => {
    expect(HELP).toContain('/workout');
    expect(HELP_NO_AI).toContain('/workout');
  });

  async function person() {
    const { env } = createTestEnv();
    const user = await signedInUser(env, 'ana@example.com');
    const client = await connectAs(env, user);
    const serverDeps = () => ({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: URL_, user, deleteAccount: async () => {} });
    return { env, user, client, run: () => runPlain({ db: env.DB, serverDeps, now: () => Date.now() }, user.id, { kind: 'workout' }) };
  }

  it('says how to get a workout when there is none, and shows no buttons', async () => {
    const p = await person();
    const r = await p.run();
    expect(r.views).toBeUndefined();
    expect(r.text).toContain('no saved workouts');
  });

  it('offers each saved workout, the newest first, as a button that starts it', async () => {
    const p = await person();
    await call(p.client, 'save_workout_template', { name: 'Push day', exercises: [{ id: BENCH, sets: 3, reps: 5, weight_kg: 60 }] });
    await call(p.client, 'save_workout_template', { name: 'Leg day', exercises: [{ id: SQUAT, sets: 3, reps: 5, weight_kg: 100 }] });
    const r = await p.run();
    expect(r.views?.map((v) => [v.view, v.label])).toEqual([['workout', 'Leg day'], ['workout', 'Push day']]);
    for (const v of r.views!) expect(v.start && 'template' in v.start).toBe(true);
    const ids = (await p.env.DB.prepare('SELECT id, name FROM workout_templates').all<{ id: string; name: string }>()).results;
    expect(r.views!.map((v) => (v.start as { template: string }).template).sort()).toEqual(ids.map((t) => t.id).sort());
  });

  it('puts the program\'s next session first, with the program\'s name and where in it', async () => {
    const p = await person();
    await call(p.client, 'save_workout_template', { name: 'Push day', exercises: [{ id: BENCH, sets: 3, reps: 5, weight_kg: 60 }] });
    await call(p.client, 'create_program', { name: 'Block 1', weeks: 4, days: [{ template_name: 'Push day' }], deload_every: 4 });
    const r = await p.run();
    expect(r.views![0]).toMatchObject({ view: 'workout', start: { program: true } });
    expect(r.views![0]!.label).toMatch(/^Next: Block 1, Week 1/);
    expect(r.views!.slice(1).map((v) => v.label)).toEqual(['Push day']);
  });

  it('shows at most five saved workouts, and keeps a long name to a button\'s width', async () => {
    const p = await person();
    for (let i = 1; i <= 7; i++) await call(p.client, 'save_workout_template', { name: `Workout ${i} ${'x'.repeat(i === 7 ? 50 : 0)}`.trim(), exercises: [{ id: BENCH, sets: 3, reps: 5, weight_kg: 60 }] });
    const r = await p.run();
    expect(r.views).toHaveLength(MAX_TEMPLATE_BUTTONS);
    for (const v of r.views!) expect(v.label!.length).toBeLessThanOrEqual(40);
    expect(r.views![0]!.label).toMatch(/…$/);
  });

  it('does not show someone else\'s workouts', async () => {
    const p = await person();
    const bo = await signedInUser(p.env, 'bo@example.com');
    await call(await connectAs(p.env, bo), 'save_workout_template', { name: 'Bo only', exercises: [{ id: BENCH, sets: 3, reps: 5, weight_kg: 60 }] });
    expect((await p.run()).views).toBeUndefined();
  });
});

describe('the buttons in Telegram', () => {
  it('open the player in the Mini App with the workout in the address, one to a row, in the workout\'s own words', () => {
    const [m] = renderReply({ type: 'text', text: 'Which workout?', views: [{ view: 'workout', start: { template: ID }, label: 'Push day' }, { view: 'workout', start: { program: true }, label: 'Next: Block 1, Week 1, Day A' }] }, URL_);
    expect(m!.markup!.inline_keyboard).toEqual([[{ text: 'Push day', web_app: { url: `${URL_}/app/view?v=workout&template=${ID}` } }], [{ text: 'Next: Block 1, Week 1, Day A', web_app: { url: `${URL_}/app/view?v=workout&program=1` } }]]);
  });

  it('keep the old wording for the other views', () => {
    expect(viewLabel({ view: 'dashboard' })).toBe('Dashboard');
    expect(viewLabel({ view: 'lift', query: 'squat' })).toBe('Lift progress: squat');
    expect(viewLabel({ view: 'workout', label: 'Leg day' })).toBe('Leg day');
  });
});
