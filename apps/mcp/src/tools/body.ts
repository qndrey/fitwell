import { PRESETS } from '@fitwell/core/data/measurements';
import { isDay } from '@fitwell/core/domain/dates';
import { movingAverage, trendChange } from '@fitwell/core/domain/stats';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { loadProgress, type ProgressDeps } from '../analytics/load';
import { CREATINE_MAX_G, CREATINE_TOO_MUCH } from '../analytics/creatineTypes';
import { summarize } from '../analytics/progress';
import { loadStreaks, streakSummary } from '../analytics/streaks';
import { todayIn } from '../data/time';
import { json, toolError } from './result';

const day = z.string().refine(isDay, 'Use YYYY-MM-DD');
const KEYS = PRESETS.map((p) => p.key) as [string, ...string[]];

export function registerBodyTools(server: McpServer, deps: ProgressDeps) {
  const { data, body } = deps;

  server.registerTool(
    'log_body',
    {
      title: 'Log body data',
      description:
        "Log weight (a weigh-in), body measurements, body fat, sleep, steps, water or creatine for one day (default today in the person's time zone); only what is given is saved, other values of that day are kept. " +
        'weight_kg: in kg (convert pounds first), one per day, logging again replaces it; the latest also updates the profile weight that calorie estimates use. ' +
        `measurements: cm, and body-fat in %, keyed by type (${KEYS.join(', ')}); Fitwell never estimates body fat, it stores the number from the person's scale or scan. ` +
        "water_ml replaces the day's total, add_water_ml adds a glass. " +
        'add_creatine_g adds what they just took ("took 5 g creatine"; several doses a day add up; "took my creatine" without an amount: what is left of creatineG in their goals, or ask), creatine_g corrects the total of the day. ' +
        'The reply has the 7-day average weight and its change, and the 14-day average of body fat: talk about those, never a single reading.',
      inputSchema: z.object({
        day: day.optional(),
        weight_kg: z.number().min(30).max(300).optional(),
        measurements: z.partialRecord(z.enum(KEYS), z.number().min(1).max(250)).optional(),
        sleep_hours: z.number().min(0).max(24).optional(),
        steps: z.number().int().min(0).max(200000).optional(),
        water_ml: z.number().int().min(0).max(20000).optional(),
        add_water_ml: z.number().int().min(1).max(5000).optional(),
        creatine_g: z.number().min(0).max(CREATINE_MAX_G).optional(),
        add_creatine_g: z.number().min(0.1).max(CREATINE_MAX_G).optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false }, // a value for a day replaces the one already logged
    },
    async ({ day: d, weight_kg, measurements: given, sleep_hours, steps, water_ml, add_water_ml, creatine_g, add_creatine_g }) => {
      const values: Record<string, number> = Object.fromEntries(Object.entries(given ?? {}).filter((e): e is [string, number] => e[1] !== undefined));
      const hasMetrics = sleep_hours !== undefined || steps !== undefined || water_ml !== undefined || add_water_ml !== undefined || creatine_g !== undefined || add_creatine_g !== undefined;
      if (weight_kg === undefined && !Object.keys(values).length && !hasMetrics) return toolError('Give at least one of weight_kg, measurements, sleep_hours, steps, water_ml, add_water_ml, creatine_g or add_creatine_g.');
      if (water_ml !== undefined && add_water_ml !== undefined) return toolError('Give water_ml or add_water_ml, not both.');
      if (creatine_g !== undefined && add_creatine_g !== undefined) return toolError('Give creatine_g or add_creatine_g, not both.');
      const bad = Object.entries(values).filter(([k, v]) => PRESETS.find((p) => p.key === k)!.kind === 'percent' && v > 70);
      if (bad.length) return toolError('Body fat is a percentage (1 to 70).');
      const profile = await data.profile();
      const when = d ?? todayIn(profile.timeZone);
      if (add_creatine_g !== undefined && !(await body.addCreatine(when, add_creatine_g, CREATINE_MAX_G))) return toolError(CREATINE_TOO_MUCH);
      const out: Record<string, unknown> = { day: when };
      if (weight_kg !== undefined) {
        await body.setWeight(when, weight_kg);
        const latest = await body.latestWeight();
        if (latest?.day === when) await data.updateProfile({ weightKg: weight_kg });
        const p = await loadProgress(deps, 90);
        const avg = p.weight.average[p.weight.average.length - 1];
        Object.assign(out, { weightKg: weight_kg, sevenDayAverageKg: avg?.kg ?? null, trendChangeKg90d: p.weight.trendChangeKg, fromGoalKg: p.weight.fromGoalKg, ...(avg ? {} : { note: 'The 7-day average appears after 3 weigh-ins within a week.' }) });
      }
      if (Object.keys(values).length) out.measurements = (await body.setMeasurements(when, values)).values;
      if (values['body-fat'] !== undefined) {
        // Readings are rarer than weigh-ins and differ by device, so smooth over 14 days from two readings.
        const pts = (await loadProgress(deps, 90)).measurements.types.find((t) => t.key === 'body-fat')?.points ?? [];
        const avg = movingAverage(pts.map((x) => ({ day: x.day, value: x.value })), 14, 2);
        const trend = trendChange(avg);
        out.bodyFat = {
          percent: values['body-fat'],
          fourteenDayAveragePct: avg.length ? Math.round(avg[avg.length - 1]!.value * 10) / 10 : null,
          trendChangePct90d: trend ? Math.round(trend.change * 10) / 10 : null,
          ...(avg.length ? {} : { note: 'The 14-day average appears after 2 readings within two weeks. Use the same device each time.' }),
        };
      }
      if (hasMetrics) {
        const m = await body.setMetrics(when, { sleepH: sleep_hours, steps, waterMl: water_ml, addWaterMl: add_water_ml, creatineG: creatine_g });
        Object.assign(out, { sleepHours: m.sleepH ?? null, steps: m.steps ?? null, waterMl: m.waterMl ?? null });
        if (creatine_g !== undefined || add_creatine_g !== undefined) {
          const goalG = (await data.goals())?.creatineG ?? null;
          Object.assign(out, { creatineG: m.creatineG ?? 0, creatineGoalG: goalG, ...(goalG === null ? { note: 'Creatine tracking is off. If they take it every day, offer to turn it on (set_goals creatine_g, with the amount they name): then every food log has a button for it and a reminder until it is logged.' } : {}) });
        }
      }
      return json({ logged: out });
    },
  );

  server.registerTool(
    'get_progress',
    {
      title: 'Progress report',
      description:
        'Progress in numbers: how the person is doing over a period (default 90 days). Weight trend and distance from goal, calories and macros against goals (days within 10 % of the calorie goal, protein reached), ' +
        'training per week and working sets per muscle, strength records (best estimated 1RM, Epley), measurement changes and streaks (as of today, when no end day is given). show_dashboard draws charts. ' +
        'energy: the calories the person actually burns, measured from their logs and weigh-ins over the last 28 days (with confidence, or a reason when there is not enough data), the calories for their goal weight, and when it is reached at the current trend. ' +
        'Prefer it to the formula once it exists (suggest_targets with expenditure_kcal gives full macros); goals change only after the person agrees. ' +
        'Describe changes neutrally, note that a trend needs several weigh-ins, and mention a streak only briefly, never as pressure.',
      inputSchema: z.object({ days: z.number().int().min(7).max(365).default(90), to: day.optional() }),
      annotations: { readOnlyHint: true },
    },
    // Streaks are as of today, so a report for an earlier period leaves them out.
    async ({ days, to }) => json({ ...summarize(await loadProgress(deps, days, to)), ...(to ? {} : { streaks: streakSummary((await loadStreaks(deps)).result) }) }),
  );
}
