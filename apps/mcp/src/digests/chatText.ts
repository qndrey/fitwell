// The digests as chat messages (T6): the same facts as the emails (weeklyFacts and traineeLines are shared), shorter, and spoken to the coach in the chat
// ("tell me what you ate") instead of to Claude. Plain text: no model is involved, so what is sent is exactly what the data says.
import type { CoachRoster } from '../analytics/coachTypes';
import type { Progress } from '../analytics/types';
import type { TodayView } from '../analytics/todayTypes';
import type { Channel } from '../data/channels';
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

/** The morning check-in from the Today data: goals, what is planned, what is waiting for training. Null when there is nothing at all to say. */
export function chatMorning(view: TodayView): string | null {
  const lines = ['Good morning.'];
  const goals = [view.goals.kcal ? `${n0(view.goals.kcal)} kcal` : '', view.goals.proteinG ? `${n0(view.goals.proteinG)} g protein` : ''].filter(Boolean);
  if (goals.length) lines.push(`Today's goals: ${goals.join(' and ')}.`);
  const meals = view.planned.filter((m) => m.items.length);
  if (meals.length) lines.push(`Planned: ${meals.map((m) => `${m.slot} (${m.items.map((i) => i.name).join(', ')})`).join('; ')}.`);
  const waiting = (view.training.assigned ?? []).filter((a) => !a.started);
  if (waiting.length) lines.push(`Training: ${waiting.slice(0, 3).map((a) => `${a.name} from ${a.from}${a.dueOn === view.day ? ' (due today)' : ''}`).join(', ')}.`);
  else if (view.training.suggested) lines.push(`Training: "${view.training.suggested.name}" has waited longest${view.training.suggested.daysSince === null ? ' (not done yet)' : ` (${plural(view.training.suggested.daysSince, 'day')} since)`}.`);
  if (lines.length === 1) return null;
  lines.push('', 'Tell me what you eat as you go, and I will keep count.');
  return lines.join('\n');
}
