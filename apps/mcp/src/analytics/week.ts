import { addDays, weekStart } from '@fitwell/core/domain/dates';
import { loadExercises } from '@fitwell/core/data/exercises';
import type { ProgramData } from '../data/programs';
import { todayIn } from '../data/time';
import type { TemplateExercise, Workout, WorkoutData } from '../data/workoutData';
import { buildMealPlan } from '../planning/mealPlan';
import { batchCooking } from '../tools/planning';
import { buildShopping, type ShoppingDeps } from '../tools/shopping';
import type { WeekData } from './weekTypes';

export type WeekDeps = ShoppingDeps & { workouts: WorkoutData; programs: ProgramData };

const weekday = (d: string) => new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const minutesOf = (w: Workout) => w.cardio?.durationMin ?? w.session?.durationMin ?? (w.startedAt && w.finishedAt ? Math.round((w.finishedAt - w.startedAt) / 60000) : null);

/** One week: the training (program or saved workouts, and what was done), the meal plan and its shopping list. `week` is a Monday; default this week. */
export async function buildWeek(deps: WeekDeps, week?: string): Promise<WeekData> {
  const { data, plans, workouts, programs, households } = deps;
  const today = todayIn((await data.profile()).timeZone);
  const thisWeek = weekStart(today);
  const next = addDays(thisWeek, 7);
  const w = week ?? thisWeek;

  const lib = new Map((await loadExercises()).exercises.map((e) => [e.ref, e.name]));
  const lines = (items: TemplateExercise[]) => items.map((e) => `${lib.get(e.id) ?? e.id} ${e.sets}×${e.seconds ? `${e.seconds} s` : e.reps}`);
  const templates = await workouts.templates();

  let program: WeekData['training']['program'] = null;
  const active = await programs.active();
  if (active) {
    const completed = await programs.completed(active.id);
    const pos = await programs.position(active);
    const first = (pos.week - 1) * active.days.length;
    program = {
      name: active.name,
      week: pos.week,
      weeks: active.weeks,
      deload: pos.deload,
      finished: pos.done,
      sessions: active.days.map((d, i) => {
        const t = templates.find((x) => x.id === d.templateId);
        const step = first + i;
        return { label: `Day ${d.label}`, name: t?.name ?? 'A workout that was deleted', status: step < completed ? 'done' : step === completed ? 'next' : 'later', exercises: t ? lines(t.exercises) : [] };
      }),
    };
  }

  const done = (await workouts.between(w, addDays(w, 6)))
    .filter((x) => x.finishedAt !== null)
    .reverse()
    .map((x) => ({ day: x.day, weekday: weekday(x.day), name: x.name ?? 'Workout', minutes: minutesOf(x) }));

  const meals = await buildMealPlan({ data, plans, households }, w);
  const plan = meals ? await plans.plan(w) : null;
  // A week that follows the household's plan shops from the household's list, with its ticks.
  const shopping = plan ? await buildShopping(deps, { week_start: w, ...(meals?.household ? { household: true } : {}) }) : null;

  return {
    weekStart: w,
    today,
    weeks: [thisWeek, next],
    training: { program, saved: program ? [] : templates.slice(0, 6).map((t) => ({ name: t.name, exercises: lines(t.exercises) })), done },
    meals,
    batch: plan ? batchCooking(plan.items).map((b) => ({ recipe: b.recipe, servings: b.cookServings, meals: b.meals })) : [],
    shopping: shopping && !('error' in shopping) ? shopping.shopping : null,
  };
}
