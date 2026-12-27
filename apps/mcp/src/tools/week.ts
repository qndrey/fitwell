import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { buildWeek, type WeekDeps } from '../analytics/week';
import weekHtml from '../ui/generated/week';
import { isMonday } from './planning';
import { toolError, VIEW_ONLY } from './result';

export const WEEK_VIEW_URI = 'ui://fitwell/week.html';

const week = z.string().refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && isMonday(d), 'Use the Monday of the week, YYYY-MM-DD');

/** The week view: the training plan, the meal prep plan and the shopping list of one week, on three tabs. */
export function registerWeekTools(server: McpServer, deps: WeekDeps) {
  const input = z.object({ week_start: week.optional().describe('Monday of the week') });
  const load = async (w: string | undefined) => {
    const data = await buildWeek(deps, w);
    return { data, structuredContent: { week: data } as unknown as Record<string, unknown> };
  };

  registerAppResource(server, 'Week plan', WEEK_VIEW_URI, { description: "A week's workouts, meal prep plan and shopping list." }, async () => ({
    contents: [{ uri: WEEK_VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: weekHtml }],
  }));

  registerAppTool(
    server,
    'show_week',
    {
      title: 'Show the week plan',
      description:
        'Opens one week on three tabs: the workout plan (the active program\'s sessions, or saved workouts, and what was trained), the meal prep plan (meals per day with calories and protein, and what to batch-cook) and the shopping list with tick boxes. ' +
        'Use it when they ask what the week looks like, for "my week", or to check the workout plan, meal plan and shopping list together. For only the meals use show_meal_plan, for only the list show_grocery_list. ' +
        'Defaults to this week, or the next when only that one has a meal plan.' +
        VIEW_ONLY,
      inputSchema: input,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: WEEK_VIEW_URI } },
    },
    async ({ week_start }) => {
      try {
        const { data, structuredContent } = await load(week_start);
        const meals = data.meals?.days.reduce((n, d) => n + d.meals.length, 0) ?? 0;
        const training = data.training.program ? `program "${data.training.program.name}" week ${data.training.program.week} of ${data.training.program.weeks}` : `${data.training.saved.length} saved workouts`;
        const text = `The week of ${data.weekStart} is open: ${training}, ${data.training.done.length} workouts done, ${meals ? `${meals} planned meals` : 'no meal plan yet'}${data.shopping ? `, ${data.shopping.leftToBuy} items left to buy` : ''}.${data.meals?.warnings.length ? ` ${data.meals.warnings.join(' ')}` : ''}${VIEW_ONLY}`;
        return { content: [{ type: 'text', text }], structuredContent };
      } catch (e) {
        return toolError(e instanceof Error ? e.message : 'The week could not be opened.');
      }
    },
  );

  registerAppTool(
    server,
    'get_week_data',
    {
      title: 'Week plan',
      description: 'Called by the week view when the person switches week.',
      inputSchema: input,
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: WEEK_VIEW_URI, visibility: ['app'] } },
    },
    async ({ week_start }) => ({ content: [{ type: 'text', text: 'Done.' }], structuredContent: (await load(week_start)).structuredContent }),
  );
}
