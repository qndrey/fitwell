import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { looksLikeBarcode, normalizeBarcode } from '@fitwell/core/ean';
import { roundForDisplay, scale, scaleExtras } from '@fitwell/core/domain/nutrition';
import { CREATINE_MAX_G, CREATINE_TOO_MUCH } from '../analytics/creatineTypes';
import { buildToday, type TodayDeps } from '../analytics/today';
import { SLOT_NAMES } from '../planning/check';
import { logPlannedMeals } from '../planning/logPlanned';
import { termsIn } from '../safety/allergens';
import { allergyNotes } from './foodLog';
import { resolveFood, type FoodDeps } from './foods';
import todayHtml from '../ui/generated/today';
import { toolError } from './result';

export const TODAY_VIEW_URI = 'ui://fitwell/today.html';
/** One tap of water: 150 ml to a litre. */
const WATER = z.number().int().min(50).max(1000);

/** The Today view: the day so far, today's planned meals, foods to log again, water and steps, and today's training, with one-tap actions. */
export function registerTodayTools(server: McpServer, deps: TodayDeps & Pick<FoodDeps, 'off'>) {
  const fresh = async () => ({ content: [{ type: 'text' as const, text: 'Done.' }], structuredContent: { today: await buildToday(deps) } as unknown as Record<string, unknown> });
  const appOnly = { ui: { resourceUri: TODAY_VIEW_URI, visibility: ['app'] } };

  registerAppResource(server, 'Today', TODAY_VIEW_URI, { description: 'What is left today, what is planned, foods to log again in one tap, water and steps, and today\'s training.' }, async () => ({
    // The camera is for scanning a barcode, and is only opened when the person asks.
    contents: [{ uri: TODAY_VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: todayHtml, _meta: { ui: { permissions: { camera: {} } } } }],
  }));

  registerAppTool(
    server,
    'show_today',
    {
      title: 'Show today',
      description:
        "Opens today on one screen: calories and protein left against the goals, today's planned meals with a one-tap \"eaten\", foods the person eats often to log again in one tap, a barcode scanner for packaged food (open this when they want to scan something), water and steps, creatine for someone who tracks it, and what they trained (with the workout that has waited longest as a suggestion). " +
        'Use it at the start of the day, or when they ask "what is left today?". For other days use get_food_log. It changes nothing until they tap.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: TODAY_VIEW_URI } },
    },
    async () => {
      try {
        const today = await buildToday(deps);
        const left = today.remaining.kcal === null ? '' : ` ${today.remaining.kcal >= 0 ? `${today.remaining.kcal} kcal left` : `${-today.remaining.kcal} kcal over`}.`;
        return { content: [{ type: 'text', text: `Today is open.${left}` }], structuredContent: { today } as unknown as Record<string, unknown> };
      } catch (e) {
        return toolError(e instanceof Error ? e.message : 'Today could not be worked out.');
      }
    },
  );

  registerAppTool(
    server,
    'get_today_data',
    {
      title: 'Today',
      description: 'Called by the Today view to refresh.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
      _meta: appOnly,
    },
    fresh,
  );

  registerAppTool(
    server,
    'today_eat_planned',
    {
      title: 'Log today\'s planned meal',
      description: "Called by the Today view: logs today's planned meals of one meal as eaten, with the planned amounts.",
      inputSchema: z.object({ slot: z.enum(SLOT_NAMES) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: appOnly,
    },
    async ({ slot }) => {
      const day = (await buildToday(deps)).day;
      const logged = await logPlannedMeals(deps.data, deps.plans, day, slot, false);
      return logged.ok ? fresh() : toolError(logged.error);
    },
  );

  registerAppTool(
    server,
    'today_quick_add',
    {
      title: 'Log a food again',
      description: 'Called by the Today view: logs an earlier entry again for today, in the meal for the current time, with the amount and nutrition it had.',
      inputSchema: z.object({ entry_id: z.string().min(1).max(64) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: appOnly,
    },
    async ({ entry_id }) => {
      const today = await buildToday(deps);
      const e = await deps.data.foodEntry(entry_id);
      if (!e) return toolError('That entry is not there any more.');
      // The same check the suggestions go through: nothing that matches an allergy word is logged in one tap.
      const allergies = (await deps.data.profile()).diet.allergies.map((a) => a.trim().toLowerCase()).filter(Boolean);
      if (termsIn(e.foodName, allergies).length > 0) return toolError(`${e.foodName} matches an allergy on the profile, so it is not logged in one tap.`);
      await deps.data.addFoodEntries([{ day: today.day, slot: today.slot, foodRef: e.foodRef, foodName: e.foodName, brand: e.brand, grams: e.grams, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat, ...(e.extras ? { extras: e.extras } : {}), estimated: e.estimated, ...(e.kcalRange ? { kcalRange: e.kcalRange } : {}) }]);
      return fresh();
    },
  );

  registerAppTool(
    server,
    'today_add_water',
    {
      title: 'Add water',
      description: "Called by the Today view: adds a glass to today's water.",
      inputSchema: z.object({ ml: WATER }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: appOnly,
    },
    async ({ ml }) => {
      await deps.body.setMetrics((await buildToday(deps)).day, { addWaterMl: ml });
      return fresh();
    },
  );

  registerAppTool(
    server,
    'today_log_creatine',
    {
      title: 'Log creatine',
      description: "Called by the Today view: adds the creatine the person says they took today. Several doses add up.",
      inputSchema: z.object({ grams: z.number().min(0.1).max(CREATINE_MAX_G) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: appOnly,
    },
    async ({ grams }) => {
      const { creatine } = await buildToday(deps);
      if (!creatine) return toolError('Creatine is not tracked. Ask your agent to turn it on.');
      if (!(await deps.body.addCreatine(creatine.day, grams, CREATINE_MAX_G))) return toolError(CREATINE_TOO_MUCH);
      return fresh();
    },
  );

  /** The product behind a scanned or typed number, with what on the profile it matches. */
  const product = async (barcode: string) => {
    const code = looksLikeBarcode(barcode) ? normalizeBarcode(barcode) : null;
    if (!code) return { error: 'That is not a barcode number. Check the digits under the bars.' };
    try {
      const food = await resolveFood(`off:${code}`, deps);
      if (!food) return { error: `Open Food Facts does not know ${code}. Tell the chat what the label says instead.` };
      const terms = (await deps.data.profile()).diet.allergies.map((x) => x.trim().toLowerCase()).filter(Boolean);
      const allergies = allergyNotes(food.name, terms, food).map((note) => note.replace(/^ALLERGY( \(may contain traces\))?: /, '').replace(/\.$/, ''));
      return { code, food, allergies };
    } catch {
      return { error: 'Open Food Facts is unavailable right now. Try again shortly.' };
    }
  };

  registerAppTool(
    server,
    'today_find_barcode',
    {
      title: 'Find a scanned product',
      description: 'Called by the Today view: looks up a scanned or typed barcode in Open Food Facts. Logs nothing.',
      inputSchema: z.object({ barcode: z.string().min(8).max(20) }),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
      _meta: appOnly,
    },
    async ({ barcode }) => {
      const hit = await product(barcode);
      if ('error' in hit) return toolError(hit.error!);
      const { food, code, allergies } = hit;
      const n = roundForDisplay(food.per100g);
      return {
        content: [{ type: 'text' as const, text: 'Found.' }],
        structuredContent: { product: { barcode: code, name: food.name, brand: food.brand ?? null, kcal: n.kcal, protein: n.protein, carbs: n.carbs, fat: n.fat, servingG: food.portions[0]?.grams ?? null, allergies } } as Record<string, unknown>,
      };
    },
  );

  registerAppTool(
    server,
    'today_log_barcode',
    {
      title: 'Log a scanned product',
      description: 'Called by the Today view: logs a product found by its barcode, for today, in the meal for the current time.',
      inputSchema: z.object({ barcode: z.string().min(8).max(20), grams: z.number().min(1).max(5000) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
      _meta: appOnly,
    },
    async ({ barcode, grams }) => {
      // The values come from the database again, not from the view.
      const hit = await product(barcode);
      if ('error' in hit) return toolError(hit.error!);
      const { food } = hit;
      const { day, slot } = await buildToday(deps);
      await deps.data.addFoodEntries([{ day, slot, foodRef: food.id, foodName: food.name, brand: food.brand ?? null, grams, ...scale(food.per100g, grams), ...(food.extras ? { extras: scaleExtras(food.extras, grams) } : {}), estimated: false }]);
      return fresh();
    },
  );
}
