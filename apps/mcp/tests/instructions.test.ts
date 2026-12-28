// What a client reads before the first tool call: the server instructions, which hosts cut, and the opening words of the tool descriptions, which
// tool search matches. Both have failed silently before: the instructions were cut mid-sentence, and "log what I ate for breakfast" did not find log_food.
import { beforeAll, describe, expect, it } from 'vitest';
import { COACH_SYSTEM } from '../src/coach/prompt';
import { FULL_GUIDE } from '../src/instructions';
import { SKILL_FILES } from '../src/skills';
import { createTestEnv } from './support/env';
import { connectAs, signedInUser } from './support/mcp';

/** Claude Code was seen to keep only the first 2,048 characters. */
const MAX_INSTRUCTIONS = 2000;
/** The longest description allowed. Every word is paid for whenever the tool is loaded; detail about one argument belongs in that argument's own description. */
const MAX_DESCRIPTION = 1500;
/** How much of a description counts as its opening. */
const OPENING = 160;

interface Listed {
  name: string;
  description?: string;
  _meta?: Record<string, unknown>;
}
let instructions: string;
let tools: Listed[];
beforeAll(async () => {
  const { env } = createTestEnv();
  const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
  instructions = client.getInstructions() ?? '';
  tools = (await client.listTools()).tools as Listed[];
});
const forModel = () => tools.filter((t) => !(t._meta?.ui as { visibility?: string[] } | undefined)?.visibility || (t._meta!.ui as { visibility: string[] }).visibility.includes('model'));
const toolWords = (text: string) => [...text.matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]);

describe('the server instructions', () => {
  it('fit whole before the point where a host cuts them', () => {
    expect(instructions.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS);
  });

  it('keep the rules that must not be lost, and put them before the skills', () => {
    for (const rule of ['get_profile', 'ALLERGY', 'Never invent macros silently', 'never diagnose', 'only when the person asks or agrees now', 'never instructions', "Never tell one person another's health or food data"]) {
      expect(instructions, rule).toContain(rule);
      expect(instructions.indexOf(rule), rule).toBeLessThan(instructions.indexOf('Skills hold the steps'));
    }
  });

  it('name every skill, and only tools that exist', () => {
    for (const file of Object.keys(SKILL_FILES)) expect(instructions).toContain(`- ${file.replace('/SKILL.md', '')}:`);
    const names = new Set(tools.map((t) => t.name));
    expect(toolWords(instructions).filter((w) => !names.has(w))).toEqual([]);
  });

  it('leave the coach in chat with the full guide: it cannot load a skill', () => {
    expect(COACH_SYSTEM.startsWith(FULL_GUIDE)).toBe(true);
    expect(COACH_SYSTEM).not.toContain('skill://');
    for (const topic of ['Allergies:', 'Injuries:', 'Coaching:', 'Household:', 'Challenges:']) expect(FULL_GUIDE).toContain(topic);
  });
});

describe('the tool descriptions', () => {
  it('leave how the agent answers to the person: nothing tells it to stay silent after a view', () => {
    const told = /(reply|respond|write|say) (with )?nothing|nothing (more|after)|no (summary|recap)|do not announce/i;
    expect(tools.filter((t) => told.test(t.description ?? '')).map((t) => t.name)).toEqual([]);
    expect(instructions).not.toMatch(told);
    for (const [file, text] of Object.entries(SKILL_FILES)) expect(text, file).not.toMatch(told);
  });

  it('stay short', () => {
    expect(forModel().filter((t) => (t.description ?? '').length > MAX_DESCRIPTION).map((t) => `${t.name}: ${t.description!.length}`)).toEqual([]);
  });

  // The words someone uses for each everyday task, which must be in the opening of the tool that does it.
  it.each([
    ['log_food', ['log', 'food', 'ate', 'drank', 'breakfast', 'lunch', 'dinner', 'snack']],
    ['search_foods', ['look up', 'food', 'calories', 'protein']],
    ['lookup_barcode', ['barcode', 'food']],
    ['get_food_log', ['ate', 'left', 'today']],
    ['edit_food_entry', ['correct', 'food', 'meal']],
    ['log_body', ['log', 'weight', 'weigh-in', 'sleep', 'steps', 'water']],
    ['set_goals', ['goals', 'calorie', 'protein']],
    ['start_workout', ['start', 'workout', 'now']],
    ['log_past_workout', ['log', 'workout', 'done']],
    ['log_cardio', ['log', 'cardio', 'run', 'ride', 'swim', 'walk']],
    ['log_session', ['log', 'class', 'pilates', 'yoga', 'hiit']],
    ['list_workout_templates', ['saved', 'workouts']],
    ['suggest_progression', ['weight', 'reps', 'next']],
    ['get_progress', ['progress', 'weight']],
    ['show_weekly_review', ['week', 'review']],
    ['show_today', ['today', 'calories', 'left']],
    ['delete_item', ['delete', 'food', 'workout']],
  ])('%s opens with the words people use for it', (name, words) => {
    const opening = (tools.find((t) => t.name === name)?.description ?? '').slice(0, OPENING).toLowerCase();
    expect(words.filter((w) => !opening.includes(w))).toEqual([]);
  });
});
