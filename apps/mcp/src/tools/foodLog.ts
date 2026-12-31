import { addDays, isDay } from '@fitwell/core/domain/dates';
import { averageExtras, EXTRA_KEYS, labelProblems, roundForDisplay, scale, scaleExtras, sum, sumExtras, toPer100g, type Extras, type Nutrients } from '@fitwell/core/domain/nutrition';
import { SLOTS, type Slot } from '@fitwell/core/schema';
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { perServing, recipeExtras, type PlanData } from '../data/planData';
import { creatineDay } from '../analytics/creatine';
import { CREATINE_MAX_G, CREATINE_TOO_MUCH } from '../analytics/creatineTypes';
import type { BodyData } from '../data/bodyData';
import { minuteOfDay, slotAt, todayIn } from '../data/time';
import type { FoodEntry, Goals, NewFoodEntry } from '../data/userData';
import { SLOT_NAMES } from '../planning/check';
import { checkAllergens, termsIn } from '../safety/allergens';
import foodHtml from '../ui/generated/food';
import { FOOD_VIEW_URI } from '../workout/plan';
import { resolveFood, type FoodDeps } from './foods';
import { json, toolError } from './result';

const day = z.string().refine(isDay, 'Use YYYY-MM-DD');
const slot = z.enum(SLOTS as [Slot, ...Slot[]]);
const extras = z.object({ fiber: z.number().min(0).max(100).optional(), sugar: z.number().min(0).max(100).optional(), addedSugar: z.number().min(0).max(100).optional(), satFat: z.number().min(0).max(100).optional(), transFat: z.number().min(0).max(100).optional(), salt: z.number().min(0).max(100).optional() });
/** A restaurant meal and the like: the calories as a range (the middle is stored), the macros as best guesses for the whole portion. */
const estimateRange = z
  .object({
    kcal_low: z.number().min(0).max(5000),
    kcal_high: z.number().min(0).max(5000),
    protein_g: z.number().min(0).max(500),
    carbs_g: z.number().min(0).max(1000),
    fat_g: z.number().min(0).max(500),
  })
  .refine((r) => r.kcal_high >= r.kcal_low, 'kcal_high must not be below kcal_low')
  // An honest range, not "anywhere": the top is at most 2.5 times the bottom plus 50 kcal.
  .refine((r) => r.kcal_high <= r.kcal_low * 2.5 + 50, 'The range is too wide to be an estimate: narrow it (the top at most 2.5 times the bottom).');
const per100g = z.object({ kcal: z.number().min(0).max(900), protein: z.number().min(0).max(100), carbs: z.number().min(0).max(100), fat: z.number().min(0).max(100) });

const round = (n: Nutrients) => roundForDisplay(n);
const roundExtras = (e: Extras): Extras => Object.fromEntries(EXTRA_KEYS.filter((k) => e[k] !== undefined).map((k) => [k, Math.round(e[k]! * 10) / 10]));
const view = (e: FoodEntry) => ({
  id: e.id,
  day: e.day,
  slot: e.slot,
  food: e.foodName,
  ...(e.brand ? { brand: e.brand } : {}),
  ...(e.foodRef ? { foodId: e.foodRef } : {}),
  grams: Math.round(e.grams * 10) / 10,
  ...round(e),
  ...(e.extras ? { extras: roundExtras(e.extras) } : {}),
  ...(e.estimated ? { estimated: true } : {}),
  ...(e.kcalRange ? { kcalRange: { low: Math.round(e.kcalRange.low), high: Math.round(e.kcalRange.high) } } : {}),
});

/** What is left of each goal (negative = over). Only goals that are set. */
function remaining(total: Nutrients, goals: Goals | null) {
  if (!goals) return undefined;
  const left: Record<string, number> = {};
  if (goals.kcal != null) left.kcal = Math.round(goals.kcal - total.kcal);
  if (goals.proteinG != null) left.protein = Math.round(goals.proteinG - total.protein);
  if (goals.carbsG != null) left.carbs = Math.round(goals.carbsG - total.carbs);
  if (goals.fatG != null) left.fat = Math.round(goals.fatG - total.fat);
  return Object.keys(left).length ? left : undefined;
}

const extrasFor = (per100g: Extras | undefined, grams: number) => {
  const e = scaleExtras(per100g, grams);
  return e ? { extras: e } : {};
};

/** Allergy matches for one food: its name against the person's words, and a packaged product's allergen tags. */
export function allergyNotes(name: string, terms: string[], food: { allergens?: string[]; traces?: string[] }): string[] {
  if (!terms.length) return [];
  const out: string[] = [];
  const byName = termsIn(name, terms);
  const tags = checkAllergens(terms, food);
  const found = [...new Set([...byName, ...tags.contains])];
  if (found.length) out.push(`ALLERGY: ${name} contains ${found.join(', ')}.`);
  if (tags.traces.length) out.push(`ALLERGY (may contain traces): ${name} may contain traces of ${tags.traces.join(', ')}.`);
  return out;
}

export interface FoodLogDeps extends FoodDeps {
  plans: PlanData;
  /** For creatine, which is logged with food but kept with the day's other numbers. */
  body: BodyData;
}

export function registerFoodLogTools(server: McpServer, deps: FoodLogDeps) {
  const { data, plans, body } = deps;
  const today = async () => todayIn((await data.profile()).timeZone);

  /** Creatine for that day, when the person tracks it: the card draws a button, and `reminder` is there until it is logged. */
  async function creatineOn(d: string, goals: Goals | null) {
    if (!goals?.creatineG) return undefined;
    const { timeZone } = await data.profile();
    const now = new Date();
    return creatineDay({ day: d, today: todayIn(timeZone, now), minute: minuteOfDay(timeZone, now), goalG: goals.creatineG, takenG: (await body.metricsOn(d))?.creatineG });
  }

  async function daySummary(d: string) {
    const entries = await data.foodEntries(d);
    const total = sum(entries);
    const goals = await data.goals();
    const creatine = await creatineOn(d, goals);
    const more = sumExtras(entries.map((e) => e.extras));
    // extras: fibre, sugars, saturated fat... summed over the entries that know them; extrasIncomplete lists the ones some entry lacks (the total is then a minimum).
    // Protein by meal, in the order of the day: protein works best spread over the day, so the split is shown (no target is claimed for a single meal).
    const meals = SLOT_NAMES.flatMap((s) => {
      const of = entries.filter((e) => e.slot === s);
      return of.length ? [{ slot: s, kcal: Math.round(sum(of).kcal), protein: Math.round(sum(of).protein * 10) / 10 }] : [];
    });
    return { day: d, entries: entries.map(view), totals: round(total), meals, extras: roundExtras(more.totals), ...(more.incomplete.length ? { extrasIncomplete: more.incomplete } : {}), remaining: remaining(total, goals), goals, ...(creatine ? { creatine } : {}) };
  }

  registerAppResource(server, 'Food log summary', FOOD_VIEW_URI, { description: 'What was just logged and the day so far against calorie and macro goals.' }, async () => ({
    contents: [{ uri: FOOD_VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: foodHtml }],
  }));

  registerAppTool(
    server,
    'log_food',
    {
      title: 'Log food',
      description:
        'Log food: what the person ate or drank, for breakfast, lunch, dinner or a snack. Takes a meal, a photo of one, a packaged product, a saved recipe or a repeat of an earlier meal, several items in one call. ' +
        'Each item is a food id from search_foods, lookup_barcode or save_custom_food (macros come from that source) with grams, a recipe with servings, or, only when nothing suitable exists, a name with estimated per-100 g values (stored as an estimate; say so). ' +
        "Convert portions to grams first. day defaults to today in the person's time zone, slot to the meal for the current time. Returns the day's totals, and allergyWarnings when something logged matches the person's allergies (tell them plainly), and creatine.reminder when they track creatine and have not logged it today (say it in one short, friendly sentence). " +
        'A meal out, or anything without a label or a database entry: use estimate_range (name, the calories as a range such as 500 to 800, best guesses for protein, carbs and fat of the whole portion), never one exact number; it is shown with its range, and you tell the person it is an estimate and how wide. ' +
        'From a photo: name each item, find it with search_foods, estimate the grams, set amount_estimated, and say what you assumed so they can correct it. ' +
        'copy_from repeats what was logged on another day (one meal with its slot, or the whole day), e.g. "same breakfast as yesterday".',
      inputSchema: z.object({
        day: day.optional(),
        slot: slot.optional().describe('For copy_from: put everything copied in this meal; default each entry keeps its meal'),
        copy_from: z.object({ day, slot: slot.optional().describe('Only this meal; default the whole day') }).optional(),
        items: z
          .array(
            z
              .object({
                food_id: z.string().optional().describe('e.g. "frida:413", "off:5701234567892", "custom:<id>"'),
                recipe: z.string().min(1).max(80).optional().describe('A saved recipe, by id ("recipe:<id>" or the id) or by name'),
                servings: z.number().positive().max(20).optional().describe('With recipe; default 1'),
                grams: z.number().positive().max(5000).optional().describe('Needed except for a recipe'),
                name: z.string().min(1).max(100).optional().describe('Only for an estimate'),
                estimate_per100g: per100g.optional().describe('Only when no food id fits'),
                estimate_range: estimateRange.optional().describe('For a meal out or anything without a label: the calories as a range and the macros as best guesses for the whole portion, with name and grams as your best guess of the portion. The middle is stored and the entry is marked as an estimate'),
                amount_estimated: z.boolean().optional().describe('The grams are a guess, e.g. from a photo of the plate: stored as an estimate (shown with ~) even though the food id gives exact macros per 100 g'),
              })
              .refine((i) => i.recipe !== undefined || i.food_id !== undefined || (i.name !== undefined && (i.estimate_per100g !== undefined || i.estimate_range !== undefined)), 'Give food_id, recipe, or name with estimate_per100g or estimate_range')
              .refine((i) => i.recipe !== undefined || i.grams !== undefined, 'grams is needed for a food or an estimate (a guess of the portion is fine for a meal out)')
              .refine((i) => i.estimate_range === undefined || (i.food_id === undefined && i.recipe === undefined && i.estimate_per100g === undefined), 'estimate_range is for a name on its own'),
          )
          .min(1)
          .max(20)
          .optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      _meta: { ui: { resourceUri: FOOD_VIEW_URI } },
    },
    async (args) => {
      if (!args.items && !args.copy_from) return toolError('Give items, copy_from, or both.');
      const profile = await data.profile();
      const d = args.day ?? todayIn(profile.timeZone);
      const s = args.slot ?? slotAt(profile.timeZone);
      const rows: NewFoodEntry[] = [];
      const missing: string[] = [];
      const allergyTerms = profile.diet.allergies.map((a) => a.trim().toLowerCase()).filter(Boolean);
      const allergyWarnings: string[] = [];
      if (args.copy_from) {
        const from = args.copy_from;
        const source = (await data.foodEntries(from.day)).filter((e) => !from.slot || e.slot === from.slot);
        if (!source.length) return toolError(`Nothing was logged: there is nothing logged on ${from.day}${from.slot ? ` for ${from.slot}` : ''} to copy.`);
        for (const e of source) {
          // Copies keep the stored snapshot (name and nutrition as logged then); the allergy check runs again in case allergies changed since.
          rows.push({ day: d, slot: args.slot ?? e.slot, foodRef: e.foodRef, foodName: e.foodName, brand: e.brand, grams: e.grams, kcal: e.kcal, protein: e.protein, carbs: e.carbs, fat: e.fat, ...(e.extras ? { extras: e.extras } : {}), estimated: e.estimated, ...(e.kcalRange ? { kcalRange: e.kcalRange } : {}) });
          allergyWarnings.push(...allergyNotes(e.foodName, allergyTerms, {}));
        }
      }
      for (const item of args.items ?? []) {
        if (item.recipe) {
          const key = item.recipe.replace(/^recipe:/, '');
          const recipe = (await plans.recipe(key)) ?? (await plans.recipeByName(item.recipe.trim()));
          if (!recipe) {
            missing.push(`recipe "${item.recipe}"`);
            continue;
          }
          const servings = item.servings ?? 1;
          const per = perServing(recipe);
          const grams = (recipe.items.reduce((n, i) => n + i.grams, 0) / recipe.servings) * servings;
          rows.push({ day: d, slot: s, foodRef: `recipe:${recipe.id}`, foodName: servings === 1 ? recipe.name : `${recipe.name} (${servings} servings)`, brand: null, grams, kcal: per.kcal * servings, protein: per.protein * servings, carbs: per.carbs * servings, fat: per.fat * servings, ...extrasFor(recipeExtras(recipe.items, servings / recipe.servings), 100), estimated: recipe.items.some((i) => !i.foodId) });
          for (const i of recipe.items) allergyWarnings.push(...allergyNotes(i.name, allergyTerms, i));
        } else if (item.food_id) {
          const food = await resolveFood(item.food_id, deps);
          if (!food) {
            missing.push(item.food_id);
            continue;
          }
          rows.push({ day: d, slot: s, foodRef: food.id, foodName: food.name, brand: food.brand ?? null, grams: item.grams!, ...scale(food.per100g, item.grams!), ...extrasFor(food.extras, item.grams!), estimated: item.amount_estimated === true });
          allergyWarnings.push(...allergyNotes(food.name, allergyTerms, food));
        } else if (item.estimate_range) {
          const r = item.estimate_range;
          rows.push({ day: d, slot: s, foodRef: null, foodName: item.name!, brand: null, grams: item.grams!, kcal: (r.kcal_low + r.kcal_high) / 2, protein: r.protein_g, carbs: r.carbs_g, fat: r.fat_g, estimated: true, kcalRange: { low: r.kcal_low, high: r.kcal_high } });
          allergyWarnings.push(...allergyNotes(item.name!, allergyTerms, {}));
        } else {
          rows.push({ day: d, slot: s, foodRef: null, foodName: item.name!, brand: null, grams: item.grams!, ...scale(item.estimate_per100g!, item.grams!), estimated: true });
          allergyWarnings.push(...allergyNotes(item.name!, allergyTerms, {}));
        }
      }
      if (missing.length) return toolError(`Nothing was logged: unknown ${missing.join(', ')}. Search again with search_foods, or list saved recipes with get_recipes.`);
      const added = await data.addFoodEntries(rows);
      return json({ logged: added.map(view), ...(allergyWarnings.length ? { allergyWarnings } : {}), ...(await daySummary(d)) });
    },
  );

  server.registerTool(
    'get_food_log',
    {
      title: 'Food log',
      description:
        "What the person ate and what is left to eat: one day (default today) with every entry and its id, the day's calories and macros, and what remains of their goals. " +
        'With days above 1: daily totals for that many days ending on day (default today), averages over the days that have food logged, and the goals.',
      inputSchema: z.object({ day: day.optional().describe('The day, or the last day of the period'), days: z.number().int().min(1).max(92).default(1) }),
      annotations: { readOnlyHint: true },
    },
    async (args) => {
      const to = args.day ?? (await today());
      if (args.days === 1) return json(await daySummary(to));
      const from = addDays(to, -(args.days - 1));
      const totals = await data.dayTotals(from, to);
      const avg = totals.length ? round(Object.fromEntries((['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => [k, totals.reduce((n, t) => n + t[k], 0) / totals.length])) as unknown as Nutrients) : null;
      const avgMore = averageExtras(totals.map((t) => t.extras));
      return json({ from, to, daysLogged: totals.length, days: totals.map((t) => ({ day: t.day, entries: t.entries, ...round(t), ...(t.extras ? { extras: roundExtras(t.extras) } : {}), ...(t.extrasIncomplete ? { extrasIncomplete: t.extrasIncomplete } : {}) })), averagePerLoggedDay: avg && { ...avg, ...(avgMore ? { extras: roundExtras(avgMore) } : {}) }, goals: await data.goals() });
    },
  );

  server.registerTool(
    'edit_food_entry',
    {
      title: 'Edit a logged food',
      description: 'Correct a logged food or meal: change the grams (nutrition is rescaled), meal slot or day of an entry from get_food_log or log_food.',
      inputSchema: z.object({ id: z.uuid(), grams: z.number().positive().max(5000).optional(), slot: slot.optional(), day: day.optional() }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async ({ id, ...patch }) => {
      const e = await data.updateFoodEntry(id, patch);
      return e ? json({ updated: view(e) }) : toolError('No such entry. Use get_food_log to see the entry ids.');
    },
  );

  registerAppTool(
    server,
    'remove_logged_food',
    {
      title: 'Undo a logged meal',
      description: 'Called by the food summary when the person taps Undo: removes the entries that were just logged.',
      inputSchema: z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
      _meta: { ui: { resourceUri: FOOD_VIEW_URI, visibility: ['app'] } },
    },
    async ({ ids }) => {
      let removed = 0;
      for (const id of ids) if (await data.deleteFoodEntry(id)) removed++;
      return json({ removed });
    },
  );

  registerAppTool(
    server,
    'food_log_creatine',
    {
      title: 'Log creatine',
      description: "Called by the food summary: adds the creatine the person says they took to that day. Several doses a day add up.",
      inputSchema: z.object({ day, grams: z.number().min(0.1).max(CREATINE_MAX_G) }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      _meta: { ui: { resourceUri: FOOD_VIEW_URI, visibility: ['app'] } },
    },
    async ({ day: d, grams }) => {
      const goals = await data.goals();
      if (!goals?.creatineG) return toolError('Creatine is not tracked. Ask your agent to turn it on.');
      if (!(await body.addCreatine(d, grams, CREATINE_MAX_G))) return toolError(CREATINE_TOO_MUCH);
      return json({ creatine: await creatineOn(d, goals) });
    },
  );

  server.registerTool(
    'save_custom_food',
    {
      title: 'Save your own food',
      description:
        "Save a food the databases don't have (e.g. from a nutrition label or a home recipe), with values per 100 g, or per serving when the label only gives those (converted here), and optional portion sizes. " +
        'From a photo of a label: use the kcal figure, not kJ. The values are checked: kcal must roughly match 4/4/9 kcal per g of protein, carbohydrate and fat, and macros cannot weigh more than the food. ' +
        'When the check fails, read the label again; if it really says that (alcohol, sweeteners), save again with values_checked. Returns an id ("custom:<id>") for log_food; search_foods finds it by name later.',
      inputSchema: z.object({
        name: z.string().min(1).max(100),
        brand: z.string().max(60).optional(),
        per100g: per100g.optional(),
        per_serving: z
          .object({ grams: z.number().positive().max(2000), kcal: z.number().min(0).max(5000), protein: z.number().min(0).max(500), carbs: z.number().min(0).max(500), fat: z.number().min(0).max(500) })
          .optional()
          .describe('Instead of per100g: the values for one serving of that many grams'),
        extras: extras.optional().describe('Fibre, sugars, saturated fat, trans fat and salt in grams, on the same basis as the macros (per100g or per_serving). Leave out what the label does not say.'),
        portions: z.array(z.object({ label: z.string().min(1).max(40), grams: z.number().positive().max(5000) })).max(10).default([]),
        values_checked: z.boolean().default(false).describe('The label really says this although the energy does not match the macros'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async ({ name, brand, per100g: given, per_serving, extras: givenExtras, portions, values_checked }) => {
      if ((given === undefined) === (per_serving === undefined)) return toolError('Give the values either per100g or per_serving, not both.');
      const values = given ?? roundForDisplay(toPer100g(per_serving!, per_serving!.grams));
      const problems = labelProblems(values);
      if (problems.impossible.length) return toolError(`Nothing was saved. ${problems.impossible.join(' ')} Read the label again.`);
      if (problems.mismatch.length && !values_checked) return toolError(`Nothing was saved. ${problems.mismatch.join(' ')} Read the label again; if it really says this (alcohol, sweeteners), save again with values_checked: true.`);
      const withServing = per_serving && !portions.some((p) => p.grams === per_serving.grams) ? [...portions, { label: 'serving', grams: per_serving.grams }] : portions;
      const extrasPer100 = givenExtras ? scaleExtras(givenExtras, per_serving ? 10000 / per_serving.grams : 100) : undefined;
      const food = await data.addCustomFood({ name, brand: brand ?? null, per100g: values, ...(extrasPer100 ? { extras: roundExtras(extrasPer100) } : {}), portions: withServing });
      return json({ food: { id: `custom:${food.id}`, name: food.name, ...(food.brand ? { brand: food.brand } : {}), per100g: food.per100g, ...(food.extras ? { extras: food.extras } : {}), portions: food.portions } });
    },
  );
}
