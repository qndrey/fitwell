// The silly award of a week or a month: one small, true and useless fact, picked by fixed rules from what was logged. Pure: no I/O, no AI.
// Never about calories, weight, a goal that was missed or a day without training: it is a joke with the person, not about them.
import { dayNumber, type Day } from '@fitwell/core/domain/dates';
import type { ReviewPeriod, SillyAward } from './reviewTypes';

export interface AwardInput {
  weekStart: Day;
  period: ReviewPeriod;
  /** How often each food was logged, most first. */
  foods: { name: string; times: number }[];
  /** Workouts of the period. `at` (minutes after midnight, the person's own clock) and `minutes` only for those done live in the player: a workout logged later has no true time. */
  workouts: { day: Day; at?: number; minutes?: number; sets: { exercise: string; count: number }[] }[];
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (day: Day) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]!;
const clock = (at: number) => `${String(Math.floor(at / 60)).padStart(2, '0')}:${String(at % 60).padStart(2, '0')}`;
const HOUR = 60;
/** "Oats" for "Oats, rolled, average values": the rest is for the food log. */
const plain = (name: string) => name.split(',')[0]!.trim();
/** Not a food to be loyal to in a joke, and nothing anyone would call a food. */
const NOT_FUNNY = /\b(beer|wine|vodka|whisky|whiskey|rum|gin|liqueur|cider|spirits?|alcohol|champagne|prosecco|cocktail|water|supplements?|medicine|vitamins?)\b/i;

/** Everything this period could win, in a fixed order. */
export function possibleAwards(i: AwardInput): SillyAward[] {
  const many = i.period === 'month' ? 3 : 1;
  const out: SillyAward[] = [];
  const live = i.workouts.flatMap((w) => (w.at === undefined ? [] : [{ ...w, at: w.at }]));

  const early = live.filter((w) => w.at >= 4 * HOUR && w.at < 7 * HOUR).sort((a, b) => a.at - b.at)[0];
  if (early) out.push({ title: 'Bravest hour', detail: `${weekday(early.day)}, ${clock(early.at)}`, remark: 'Even the kettlebell was asleep.' });

  // After midnight still belongs to the evening before.
  const evening = (at: number) => (at < 4 * HOUR ? at + 24 * HOUR : at);
  const late = live.filter((w) => evening(w.at) >= 21 * HOUR).sort((a, b) => evening(b.at) - evening(a.at))[0];
  if (late) out.push({ title: 'Night shift', detail: `${weekday(late.day)}, ${clock(late.at)}`, remark: 'Somebody had to lock up.' });

  const long = live.filter((w) => w.minutes !== undefined && w.minutes >= 75 && w.minutes <= 240).sort((a, b) => b.minutes! - a.minutes!)[0];
  if (long) out.push({ title: 'Longest stay', detail: `${weekday(long.day)}, ${long.minutes} min`, remark: 'The bench asked for rent.' });

  const food = i.foods.filter((f) => !NOT_FUNNY.test(f.name)).sort((a, b) => b.times - a.times || a.name.localeCompare(b.name))[0];
  if (food && food.times >= 4 * many) out.push({ title: 'Most loyal food', detail: `${plain(food.name)}, ${food.times} times`, remark: 'Always there for you.' });

  const sets = new Map<string, number>();
  for (const w of i.workouts) for (const s of w.sets) sets.set(s.exercise, (sets.get(s.exercise) ?? 0) + s.count);
  const [favourite, count] = [...sets].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? [];
  if (favourite && count! >= 6 * many) out.push({ title: 'Teacher’s pet', detail: `${favourite}, ${count} sets`, remark: 'The other exercises have noticed.' });
  return out;
}

/** One award for a period, the same one every time it is opened; the next period starts at the next kind, so it is not the same joke every week. */
export function sillyAward(i: AwardInput): SillyAward | null {
  const all = possibleAwards(i);
  return all.length ? all[Math.floor(dayNumber(i.weekStart) / 7) % all.length]! : null;
}
