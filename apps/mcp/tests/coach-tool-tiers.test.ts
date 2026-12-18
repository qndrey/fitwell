// The tool sets of the two tiers (T10): the fast model gets a short list, which must be real, small, and must not lose a single "ask first".
import { describe, expect, it } from 'vitest';
import { FAST_TOOLS, toolboxFor, type ToolboxOptions } from '../src/coach/tools';
import { PLANNING_TOOLS } from '../src/coach/router';
import { cachedOff } from '../src/data/offCache';
import { createTestEnv } from './support/env';
import { offlineOff, signedInUser } from './support/mcp';

async function box(options: ToolboxOptions = {}) {
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'coach@example.com');
  return toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} }, options);
}

const size = (b: Awaited<ReturnType<typeof box>>) => JSON.stringify(b.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }))).length;

describe('the fast tier\'s tools', () => {
  it('are about 25 real tools, all of them there in the full set', async () => {
    const full = new Set((await box()).tools.map((t) => t.name));
    // A session already done is logged with an exercise id, which only search_exercises gives.
    expect(FAST_TOOLS.has('search_exercises')).toBe(true);
    for (const planning of ['save_meal_plan', 'create_program', 'suggest_meals', 'start_workout']) expect(FAST_TOOLS.has(planning), planning).toBe(false);
    expect(FAST_TOOLS.size).toBeGreaterThanOrEqual(20);
    expect(FAST_TOOLS.size).toBeLessThanOrEqual(30);
    for (const name of FAST_TOOLS) expect(full.has(name), `${name} is a real tool`).toBe(true);
  });

  it('are what the fast model is given, plus open_view and hand_over, in a fixed order', async () => {
    const fast = await box({ only: FAST_TOOLS, handOver: true, views: true });
    const names = fast.tools.map((t) => t.name);
    expect(new Set(names)).toEqual(new Set([...FAST_TOOLS, 'hand_over', 'open_view']));
    expect(names).toEqual([...names].sort());
  });

  it('leave out what a plan, a program, an injury, a friend or a coach needs: the smart model has those', async () => {
    const fast = new Set((await box({ only: FAST_TOOLS })).tools.map((t) => t.name));
    // search_exercises is also how a finished session is logged (an exercise id), so the fast model has it; start_workout, plans and programs stay out.
    for (const name of PLANNING_TOOLS) if (!['get_planning_context', 'search_exercises'].includes(name)) expect(fast.has(name), name).toBe(false);
    for (const name of ['send_to_friend', 'accept_friend', 'offer_coaching', 'create_challenge', 'invite_to_household', 'import_recipe', 'export_my_data']) expect(fast.has(name), name).toBe(false);
  });

  it('make a prompt a fraction of the size: that, more than the model, is what makes a cold turn cheap', async () => {
    const full = await box();
    const fast = await box({ only: FAST_TOOLS, handOver: true, views: true });
    // About a third: a little over with search_exercises, which logging a finished session needs.
    expect(size(fast)).toBeLessThan(size(full) * 0.4);
    expect(fast.tools.length).toBeLessThan(full.tools.length * 0.4);
  });

  it('need a yes exactly where the full set does: moving to the cheaper model loses no confirmation', async () => {
    const full = await box();
    const fast = await box({ only: FAST_TOOLS, handOver: true, views: true });
    const asks = (b: typeof full) => Object.fromEntries(b.tools.filter((t) => FAST_TOOLS.has(t.name)).map((t) => [t.name, t.needsConfirmation]));
    expect(asks(fast)).toEqual(asks(full));
    // The ones the fast model can reach that change or remove things do ask.
    for (const name of ['delete_item', 'edit_food_entry', 'log_body', 'set_goals', 'update_profile']) expect(fast.tools.find((t) => t.name === name)?.needsConfirmation, name).toBe(true);
    // And the two it alone has never do (nothing happens: a button, a handover).
    for (const name of ['hand_over', 'open_view']) expect(fast.tools.find((t) => t.name === name)?.needsConfirmation, name).toBe(false);
  });

  it('give hand_over only to a toolbox that asks for it, and never run it as a tool', async () => {
    expect((await box()).tools.map((t) => t.name)).not.toContain('hand_over');
    const fast = await box({ only: FAST_TOOLS, handOver: true });
    expect(fast.tools.map((t) => t.name)).toContain('hand_over');
    expect(await (await box()).run('hand_over', {})).toMatchObject({ isError: true });
  });

  it('keep the tools only a view\'s buttons call out of every list, unless the code asks for them', async () => {
    expect((await box()).tools.map((t) => t.name)).not.toContain('today_add_water');
    expect((await box({ only: new Set(['today_add_water']), appTools: true })).tools.map((t) => t.name)).toEqual(['today_add_water']);
  });
});

describe('a tool result', () => {
  it('comes back as structured data too, for code that reads it', async () => {
    const b = await box();
    const r = await b.run('get_streaks', {});
    expect(r.isError).toBe(false);
    expect(r.data).toBeDefined();
  });
});
