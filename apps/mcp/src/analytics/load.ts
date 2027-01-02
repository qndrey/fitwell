import { loadExercises } from '@fitwell/core/data/exercises';
import type { BodyData } from '../data/bodyData';
import { minuteOfDay, todayIn } from '../data/time';
import type { UserData } from '../data/userData';
import type { Workout, WorkoutData } from '../data/workoutData';
import { friendlyFoodName } from '@fitwell/core/domain/foodNames';
import { sillyAward } from './awards';
import { addDays, dayDiff, dayNumber, weekStart as mondayOf } from '@fitwell/core/domain/dates';
import { bmr, surelyAdult } from '@fitwell/core/domain/energy';
import { buildMuscleMap } from './muscles';
import { muscleVerdicts } from './muscleVerdicts';
import { buildProgress, rangeStart, type Progress } from './progress';
import { buildWeeklyReview, weekEndOf, weeksIn, type ReviewPeriod, type WeekReview } from './review';
import type { SavedNotes } from './reviewTypes';

export interface ProgressDeps {
  data: UserData;
  workouts: WorkoutData;
  body: BodyData;
}

/** Reads the rows for a period (a handful of indexed queries) and computes the progress numbers. */
export async function loadProgress(deps: ProgressDeps, days: number, to?: string): Promise<Progress> {
  const profile = await deps.data.profile();
  const today = todayIn(profile.timeZone);
  const end = to ?? today;
  const from = rangeStart(end, days);
  const lib = await loadExercises();
  const muscles = new Map(lib.exercises.map((e) => [e.ref, { primary: e.primary, secondary: e.secondary }]));
  const [weights, measurements, metrics, nutrition, workouts, goals, creatineSince] = await Promise.all([
    deps.body.weights(from, end),
    deps.body.measurements(from, end),
    deps.body.metrics(from, end),
    deps.data.dayTotals(from, end),
    deps.workouts.between(from, end),
    deps.data.goals(),
    deps.body.firstCreatineDay(),
  ]);
  const weightKg = weights.at(-1)?.kg ?? profile.weightKg;
  const bmrKcal = profile.sex && profile.birthYear && profile.heightCm && weightKg ? bmr({ sex: profile.sex, ageYears: Number(end.slice(0, 4)) - profile.birthYear, heightCm: profile.heightCm, weightKg }) : undefined;
  return buildProgress({ from, to: end, weights, measurements, metrics, nutrition, workouts, goals, creatineSince, musclesOf: (ref) => muscles.get(ref) ?? { primary: [], secondary: [] }, bmrKcal, maybeMinor: profile.birthYear !== null && !surelyAdult(profile.birthYear, Number(end.slice(0, 4))), today });
}

/** When it started and how long it took, only for a workout done live in the player: its row was made at the moment it started. One logged later has a time that was worked out. */
function liveTime(w: Workout, timeZone: string): { at?: number; minutes?: number } {
  if (w.type !== 'strength' || !w.startedAt || !w.finishedAt || Math.abs(w.createdAt - w.startedAt) > 60_000 || todayIn(timeZone, new Date(w.startedAt)) !== w.day) return {};
  return { at: minuteOfDay(timeZone, new Date(w.startedAt)), minutes: Math.round((w.finishedAt - w.startedAt) / 60_000) };
}

export interface ReviewDeps extends ProgressDeps {
  plans: import('../data/planData').PlanData;
  notes: import('../data/reviewNotes').ReviewNotesData;
}

/**
 * The weekly review for the week starting on `weekStart` (a Monday); the default is the most useful week to look at now.
 * For `period: 'month'` it is the four weeks that end with that week, compared with the same days four weeks earlier.
 */
export async function loadWeeklyReview(deps: ReviewDeps, weekStart?: string, period: ReviewPeriod = 'week', write?: Partial<SavedNotes>): Promise<WeekReview> {
  const { timeZone } = await deps.data.profile();
  const today = todayIn(timeZone);
  // Early in the week (Monday, Tuesday) there is hardly anything to review yet, so look at the week that just ended.
  const monday = mondayOf(today);
  const last = weekStart ?? (dayDiff(monday, today) < 2 ? addDays(monday, -7) : monday);
  if (last > today) throw new Error(`The week of ${last} has not started yet.`);
  const start = addDays(last, -7 * (weeksIn(period) - 1));
  const { end } = weekEndOf(start, today, period);
  const counted = dayNumber(end) - dayNumber(start) + 1;
  // Notes Claude wrote for this period are saved first, so the review below (and every later one) carries them.
  if (write && (write.training || write.nutrition)) {
    try {
      await deps.notes.save(period, start, write);
    } catch {
      throw new Error('The notes could not be saved. Try again.');
    }
  }
  const [saved, week, previous, history, plan] = await Promise.all([deps.notes.get(period, start), loadProgress(deps, counted, end), loadProgress(deps, counted, addDays(end, -7 * weeksIn(period))), loadProgress(deps, 120, end), period === 'week' ? deps.plans.plan(start) : null]);
  // A verdict per muscle group: the period's sets a week against the usual range and the period before.
  const lib = await loadExercises();
  const musclesOf = new Map(lib.exercises.map((e) => [e.ref, { primary: e.primary, secondary: e.secondary }]));
  const weeks = weeksIn(period);
  const loads = await deps.workouts.between(addDays(end, -(weeks * 14 - 1)), end);
  const map = buildMuscleMap({ workouts: loads, to: end, weeks, musclesOf: (ref) => musclesOf.get(ref) ?? { primary: [], secondary: [] } });
  const review = buildWeeklyReview({
    weekStart: start,
    period,
    today,
    week,
    previous,
    history,
    saved,
    plan: plan ? { meals: plan.items.filter((i) => i.day <= end).length, logged: plan.items.filter((i) => i.day <= end && i.loggedAt).length } : null,
  });
  review.muscles = muscleVerdicts(map, counted < 7 * weeks);
  if (!review.inProgress) {
    const award = sillyAward({
      weekStart: start,
      period,
      foods: (await deps.data.frequentFoods(start, end, 10)).map((f) => ({ name: friendlyFoodName(f.name), times: f.times })),
      workouts: loads.filter((w) => w.day >= start && w.finishedAt !== null).map((w) => ({ day: w.day, ...liveTime(w, timeZone), sets: w.exercises.map((e) => ({ exercise: e.exerciseName, count: e.sets.filter((s) => s.done && s.type === 'working').length })) })),
    });
    if (award) review.award = award;
  }
  return review;
}
