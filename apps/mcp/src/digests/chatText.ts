// The digests as chat messages (T6): the same facts as the emails (weeklyFacts and traineeLines are shared), shorter, and spoken to the coach in the chat
// ("tell me what you ate") instead of to Claude. Plain text: no model is involved, so what is sent is exactly what the data says.
import type { CoachRoster } from '../analytics/coachTypes';
import type { Progress } from '../analytics/types';
import type { TodayView } from '../analytics/todayTypes';
import type { StreakResult } from '@fitwell/core/domain/streaks';
import type { Channel } from '../data/channels';
import { grams } from '../analytics/creatineTypes';
import { n0, plural, short, traineeLines, weekdayOf, weeklyFacts } from './compose';

/** How to pause these, in each app's own words. Added to every reminder, so nobody has to remember or look for it. */
export const STOP_HINT: Record<Channel, string> = { telegram: 'Send /stop to pause these.', whatsapp: 'Reply STOP to pause these.', imessage: 'Reply STOP to pause these.' };

export function chatWeekly(progress: Progress, streaks: { trainingWeeks: number; loggingDays: number }): string {
  return [...weeklyFacts(progress, streaks), '', 'Want to go through it? Ask me how the week went.'].join('\n');
}

export function chatNudge(i: { lastDay: string; daysAgo: number }): string {
  return [`Nothing logged since ${weekdayOf(i.lastDay)} ${short(i.lastDay)}, ${plural(i.daysAgo, 'day')} ago.`, '', 'Tell me what you ate or how you trained and I will log it. Yesterday counts too. If this is a break you meant to take, that is fine.'].join('\n');
}

export function chatAssigned(i: { today: string; items: { name: string; from: string; dueOn: string }[] }): string {
  return [
    i.items.length === 1 ? 'A workout from your coach is waiting.' : `${i.items.length} workouts from your coach are waiting.`,
    '',
    ...i.items.map((a) => `${a.name} (from ${a.from}), ${a.dueOn === i.today ? 'due today' : `due ${weekdayOf(a.dueOn)} ${short(a.dueOn)}`}`),
    '',
    'Say "start it" and I will open it. If it does not suit this week, say "dismiss it".',
  ].join('\n');
}

export function chatCoach(roster: CoachRoster): string {
  const lines = [`Your trainees, as of ${weekdayOf(roster.today)} ${short(roster.today)}.`, ''];
  for (const t of roster.trainees.filter((x) => x.status === 'active')) lines.push(...traineeLines(t), '');
  lines.push('Ask me for the detail on anyone.');
  return lines.join('\n');
}

/** The plan and the training waiting, in a line or two: the same words in the morning check-in and in /today. */
function planAndTraining(view: TodayView): string[] {
  const lines: string[] = [];
  const meals = view.planned.filter((m) => m.items.length);
  if (meals.length) lines.push(`Planned: ${meals.map((m) => `${m.slot} (${m.items.map((i) => i.name).join(', ')})`).join('; ')}.`);
  const waiting = (view.training.assigned ?? []).filter((a) => !a.started);
  if (waiting.length) lines.push(`Training: ${waiting.slice(0, 3).map((a) => `${a.name} from ${a.from}${a.dueOn === view.day ? ' (due today)' : ''}`).join(', ')}.`);
  else if (view.training.suggested) lines.push(`Training: "${view.training.suggested.name}" has waited longest${view.training.suggested.daysSince === null ? ' (not done yet)' : ` (${plural(view.training.suggested.daysSince, 'day')} since)`}.`);
  return lines;
}

/** The morning check-in from the Today data: goals, what is planned, what is waiting for training. Null when there is nothing at all to say. */
export function chatMorning(view: TodayView): string | null {
  const lines = ['Good morning.'];
  const goals = [view.goals.kcal ? `${n0(view.goals.kcal)} kcal` : '', view.goals.proteinG ? `${n0(view.goals.proteinG)} g protein` : ''].filter(Boolean);
  if (goals.length) lines.push(`Today's goals: ${goals.join(' and ')}.`);
  lines.push(...planAndTraining(view));
  if (lines.length === 1) return null;
  lines.push('', 'Tell me what you eat as you go, and I will keep count.');
  return lines.join('\n');
}

/** /today: the day so far against the goals, what is planned, the training waiting, water. Always says something. */
export function chatToday(view: TodayView): string {
  const lines: string[] = [];
  const kcal = view.goals.kcal ? `${n0(view.eaten.kcal)} of ${n0(view.goals.kcal)} kcal` : `${n0(view.eaten.kcal)} kcal`;
  const protein = view.goals.proteinG ? `${n0(view.eaten.protein)} of ${n0(view.goals.proteinG)} g protein` : `${n0(view.eaten.protein)} g protein`;
  lines.push(`Today so far: ${kcal}, ${protein}.`);
  const left = [view.remaining.kcal !== null ? `${n0(Math.abs(view.remaining.kcal))} kcal ${view.remaining.kcal < 0 ? 'over' : 'left'}` : '', view.remaining.protein !== null ? `${n0(Math.abs(view.remaining.protein))} g protein ${view.remaining.protein < 0 ? 'over' : 'to go'}` : ''].filter(Boolean);
  if (left.length) lines.push(`${left.join(', ')}.`);
  lines.push(...planAndTraining(view));
  if (view.creatine) lines.push(view.creatine.reminder ?? `Creatine: ${grams(view.creatine.takenG)}, logged.`);
  if (view.waterMl > 0 || view.waterGoalMl) lines.push(`Water: ${n0(view.waterMl)}${view.waterGoalMl ? ` of ${n0(view.waterGoalMl)}` : ''} ml.`);
  return lines.join('\n');
}

/** /streak: the runs in progress, in a line each. */
export function chatStreaks(result: StreakResult): string {
  const lines: string[] = [];
  if (result.training.status === 'ok') {
    const t = result.training.streak;
    lines.push(t.current > 0 ? `Training: ${plural(t.current, 'week')} in a row${t.atLeast ? ' or more' : ''}. This week: ${t.running.done} of ${t.running.target}${t.running.met ? ', done' : ''}.` : `Training: no run going. This week: ${t.running.done} of ${t.running.target}.`);
  } else lines.push('Training: set a weekly workout goal and I will count it.');
  const l = result.loggingDays;
  lines.push(l.current > 0 ? `Logging: ${plural(l.current, 'day')} in a row${l.atLeast ? ' or more' : ''}.` : 'Logging: no run going. Log something today to start one.');
  return lines.join('\n');
}
