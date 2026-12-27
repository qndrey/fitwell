// Messages answered by code, with no model (T10): the commands and a few exact phrases that always mean the same thing. Free, instant, and the same
// every time. Anything not recognised EXACTLY is left to a model: a loose guess here would do the wrong thing for real (log the wrong meal).
import { loadProgress } from '../analytics/load';
import { buildToday } from '../analytics/today';
import { loadStreaks } from '../analytics/streaks';
import { addDays, type Day } from '@fitwell/core/domain/dates';
import { SLOTS, type Slot } from '@fitwell/core/schema';
import { toolboxFor } from '../coach/tools';
import { BodyData } from '../data/bodyData';
import { CoachingData } from '../data/coaching';
import { PlanData } from '../data/planData';
import { ProgramData } from '../data/programs';
import { todayIn } from '../data/time';
import { UserData } from '../data/userData';
import { findUser, type User } from '../data/users';
import { WorkoutData } from '../data/workoutData';
import { chatStreaks, chatToday } from '../digests/chatText';
import { weeklyFacts } from '../digests/compose';
import type { ServerDeps } from '../server';
import type { ViewRequest } from './types';

export type PlainCommand =
  | { kind: 'today' }
  | { kind: 'streak' }
  | { kind: 'week' }
  | { kind: 'view'; view: 'dashboard' | 'meal_plan' | 'week' | 'shopping' }
  | { kind: 'water'; ml: number }
  | { kind: 'again'; slot?: Slot }
  | { kind: 'workout' };

export interface PlainReply {
  text: string;
  views?: ViewRequest[];
}

export const DEFAULT_WATER_ML = 250;
export const WATER_RANGE = { min: 50, max: 2000 } as const;

const slotWord = (w: string | undefined): Slot | undefined => {
  if (!w) return undefined;
  const slot = w.replace(/s$/, '') === 'snack' ? 'snacks' : w;
  return (SLOTS as readonly string[]).includes(slot) ? (slot as Slot) : undefined;
};

/** The command a message is, when it is exactly one; null for everything else. */
export function parsePlain(text: string): PlainCommand | null {
  const t = text.trim().toLowerCase().replace(/[.!]+$/, '').replace(/\s+/g, ' ');
  const cmd = /^\/([a-z_]+)(?:@\w+)?(?: (.*))?$/.exec(t);
  if (cmd) {
    const [, name, arg] = cmd;
    if (name === 'today' && !arg) return { kind: 'today' };
    if ((name === 'streak' || name === 'streaks') && !arg) return { kind: 'streak' };
    if (name === 'week' && !arg) return { kind: 'week' };
    if (name === 'plan' && !arg) return { kind: 'view', view: 'week' };
    if (name === 'shopping' && !arg) return { kind: 'view', view: 'shopping' };
    if (name === 'dashboard' && !arg) return { kind: 'view', view: 'dashboard' };
    if ((name === 'mealplan' || name === 'meal_plan') && !arg) return { kind: 'view', view: 'meal_plan' };
    if ((name === 'workout' || name === 'workouts') && !arg) return { kind: 'workout' };
    if (name === 'water') {
      if (!arg) return { kind: 'water', ml: DEFAULT_WATER_ML };
      const ml = /^(\d{2,4})(?: ?ml)?$/.exec(arg)?.[1];
      return ml ? water(Number(ml)) : null;
    }
    return null;
  }
  const slotRe = '(breakfast|lunch|dinner|snacks?)';
  const again = new RegExp(`^(?:(?:the )?same|repeat)(?: ${slotRe})?(?: as)? yesterday(?:'s)?(?: ${slotRe})?$`).exec(t);
  if (again) {
    const slot = slotWord(again[1] ?? again[2]);
    return slot ? { kind: 'again', slot } : { kind: 'again' };
  }
  if (/^(?:water|drank water|had water)$/.test(t)) return { kind: 'water', ml: DEFAULT_WATER_ML };
  const ml = /^\+?(\d{2,4}) ?ml(?: of)?(?: water)?$/.exec(t)?.[1] ?? /^water (\d{2,4})(?: ?ml)?$/.exec(t)?.[1];
  return ml ? water(Number(ml)) : null;
}

/** A glass or a bottle, not a typo or a joke: anything outside it is left to a model (or to the person). */
const water = (ml: number): PlainCommand | null => (ml >= WATER_RANGE.min && ml <= WATER_RANGE.max ? { kind: 'water', ml } : null);

/** The most buttons /workout shows: the program's next session, a couple of assigned workouts, and the most recent saved ones. */
export const MAX_ASSIGNED_BUTTONS = 2;
export const MAX_TEMPLATE_BUTTONS = 5;
const BUTTON_CHARS = 40;
const clip = (text: string) => (text.length > BUTTON_CHARS ? `${text.slice(0, BUTTON_CHARS - 1).trimEnd()}…` : text);

export interface PlainDeps {
  db: D1Database;
  /** The server's ordinary dependencies for this person, for the commands that go through a tool. */
  serverDeps(user: User): ServerDeps;
  now?: () => number;
}

const FAILED = 'That did not work. Try again, or tell me in words.';

export async function runPlain(deps: PlainDeps, userId: string, cmd: PlainCommand): Promise<PlainReply> {
  const user = await findUser(deps.db, userId);
  if (!user) return { text: FAILED };
  const data = new UserData(deps.db, userId);
  const workouts = new WorkoutData(deps.db, userId);
  const body = new BodyData(deps.db, userId);
  const now = deps.now?.() ?? Date.now();
  const timeZone = (await data.profile()).timeZone;
  const today: Day = todayIn(timeZone, new Date(now));
  switch (cmd.kind) {
    case 'today': {
      const coaching = new CoachingData(deps.db, userId, workouts, new ProgramData(deps.db, userId), () => now);
      return { text: chatToday(await buildToday({ data, plans: new PlanData(deps.db, userId), workouts, body, coaching }, new Date(now))) };
    }
    case 'streak':
      return { text: chatStreaks((await loadStreaks({ data, workouts, body })).result) };
    case 'week': {
      const progress = await loadProgress({ data, workouts, body }, 7, today);
      const { result } = await loadStreaks({ data, workouts, body });
      // The numbers in words, and the week's full review (the same view as in Claude) one tap away.
      return { text: weeklyFacts(progress, { trainingWeeks: result.training.status === 'ok' ? result.training.streak.current : 0, loggingDays: result.loggingDays.current }).join('\n'), views: [{ view: 'review' }] };
    }
    case 'view':
      return { text: 'Here you go.', views: [{ view: cmd.view }] };
    case 'workout': {
      const programs = new ProgramData(deps.db, userId);
      const coaching = new CoachingData(deps.db, userId, workouts, programs, () => now);
      const views: ViewRequest[] = [];
      const program = await programs.active();
      if (program) {
        const pos = await programs.position(program);
        if (!pos.done) views.push({ view: 'workout', start: { program: true }, label: clip(`Next: ${program.name}, ${pos.label}`) });
      }
      for (const a of (await coaching.toDo()).slice(0, MAX_ASSIGNED_BUTTONS)) views.push({ view: 'workout', start: { assignment: a.assignmentId }, label: clip(`Assigned: ${a.name}`) });
      for (const t of (await workouts.templates()).slice(0, MAX_TEMPLATE_BUTTONS)) views.push({ view: 'workout', start: { template: t.id }, label: clip(t.name) });
      if (!views.length) return { text: 'You have no saved workouts yet. Ask Claude or ChatGPT to plan one and save it, then /workout lists it here.' };
      return { text: 'Which workout? It opens here, in Telegram.', views };
    }
    case 'water': {
      await body.setMetrics(today, { addWaterMl: cmd.ml });
      return { text: `Added ${cmd.ml} ml of water.` };
    }
    case 'again': {
      // Through the same tool the coach uses, so the allergy check and every other rule apply as they do for a model.
      const toolbox = await toolboxFor(deps.serverDeps(user), { only: new Set(['log_food']) });
      try {
        const r = await toolbox.run('log_food', { copy_from: { day: addDays(today, -1), ...(cmd.slot ? { slot: cmd.slot } : {}) } });
        if (r.isError) return { text: r.text.replace(/^Nothing was logged: /, "I could not repeat that: ") };
        const logged = ((r.data?.logged ?? []) as { food?: string; kcal?: number }[]).filter((e) => e.food);
        const warnings = (r.data?.allergyWarnings ?? []) as string[];
        const kcal = Math.round(logged.reduce((n, e) => n + (e.kcal ?? 0), 0));
        const names = logged.slice(0, 5).map((e) => e.food);
        return { text: [`Logged again from yesterday${cmd.slot ? ` (${cmd.slot})` : ''}: ${names.join(', ')}${logged.length > names.length ? ` and ${logged.length - names.length} more` : ''}. About ${kcal} kcal.`, ...warnings.map((w) => `Allergy note: ${w}`)].join('\n') };
      } finally {
        await toolbox.close();
      }
    }
  }
}
