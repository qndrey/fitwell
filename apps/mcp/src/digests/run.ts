// The cron job behind the email digests (E1): once an hour it looks at each person who turned a digest on and sends what is due in their own local time.
// Coach summary (B7): Monday morning, once a week, only for a coach whose trainees have accepted. Assigned-workout reminder (B7): in the local morning, once a day, only when an assigned workout is due and not started. Weekly summary: Sunday evening, once a week. Nudge: after 3 or more days without a log, in the evening, once per lapse (not again until they log and lapse anew).
import { addDays, dayNumber, weekStart } from '@fitwell/core/domain/dates';
import type { Day } from '@fitwell/core/domain/dates';
import { loadProgress } from '../analytics/load';
import { loadStreaks } from '../analytics/streaks';
import type { Mailer } from '../auth/mailer';
import { BodyData } from '../data/bodyData';
import { CoachingData } from '../data/coaching';
import { claim, recipients, release, type DigestKind } from '../data/digests';
import { ProgramData } from '../data/programs';
import { todayIn } from '../data/time';
import { UserData } from '../data/userData';
import { WorkoutData } from '../data/workoutData';
import { buildRoster } from '../analytics/coach';
import { buildToday } from '../analytics/today';
import { PlanData } from '../data/planData';
import type { Mail } from '../auth/mailer';
import { chatAssigned, chatCoach, chatMorning, chatNudge, chatWeekly, STOP_HINT } from './chatText';
import type { ChatDelivery } from './chat';
import { assignedMail, coachMail, noTrainees, nudgeMail, quietWeek, unsubscribeUrl, weeklyMail } from './compose';

/** Local evening: digests go out from 18:00 to 21:59, so a missed hourly run is made up within the evening and nothing arrives at night. */
export const SEND_FROM_HOUR = 18;
export const SEND_UNTIL_HOUR = 22;
/** The assigned-workout reminder goes out in the local morning (07:00 to 10:59), when the day's training can still be planned. */
export const REMIND_FROM_HOUR = 7;
export const REMIND_UNTIL_HOUR = 11;
/** A workout that is overdue by more than this many days is not mentioned again: the person has moved on, and a daily email would only nag. */
export const REMIND_OVERDUE_DAYS = 3;
export const NUDGE_AFTER_DAYS = 3;
/** Nobody who has not logged anything for this long is nudged: that is a person who left, not one who is taking a few days off. */
export const NUDGE_UNTIL_DAYS = 45;

export interface DigestDeps {
  db: D1Database;
  mailer: Mailer;
  publicUrl: string;
  now?: () => number;
  /** Addresses that never get email (the reviewers' demo account, the local dev person). */
  skip?: (email: string) => boolean;
  /** Where chat apps are reached (T6). Without it everything goes by email, as before. */
  chat?: ChatDelivery;
}

export interface DigestRun {
  weekly: number;
  nudge: number;
  assigned: number;
  coach: number;
  failed: number;
  /** The morning check-in (chat only); present only once one was sent. */
  morning?: number;
}

/** The person's local hour and weekday (0 = Sunday) at `now`. */
function localClock(timeZone: string, now: number): { hour: number; weekday: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date(now));
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? 'Sun');
    return { hour, weekday };
  } catch {
    return { hour: 0, weekday: 1 }; // an unknown zone gets nothing rather than something at the wrong time
  }
}

export async function runDigests(deps: DigestDeps): Promise<DigestRun> {
  const now = deps.now?.() ?? Date.now();
  const out: DigestRun = { weekly: 0, nudge: 0, assigned: 0, coach: 0, failed: 0 };
  let people: Awaited<ReturnType<typeof recipients>>;
  try {
    people = await recipients(deps.db);
  } catch (e) {
    // The list could not be read (for instance the migration is not applied yet): say so and stop, rather than failing the whole run every hour.
    console.error('digest recipients', e instanceof Error ? e.message : String(e));
    return { ...out, failed: 1 };
  }
  for (const r of people) {
    if (deps.skip?.(r.email)) continue;
    try {
      const data = new UserData(deps.db, r.id);
      const profile = await data.profile();
      const { hour, weekday } = localClock(profile.timeZone, now);
      const evening = hour >= SEND_FROM_HOUR && hour < SEND_UNTIL_HOUR;
      const morning = hour >= REMIND_FROM_HOUR && hour < REMIND_UNTIL_HOUR;
      if (!evening && !morning) continue;
      const today = todayIn(profile.timeZone, new Date(now));
      const workouts = new WorkoutData(deps.db, r.id);
      const body = new BodyData(deps.db, r.id);
      // Where this person is reached: chat when an app is connected (and not paused), else email; they can ask for email only or both (T6).
      const targets = deps.chat ? await deps.chat.targets(r.id, now) : [];
      const viaChat = r.via !== 'email' && targets.length > 0;
      const viaEmail = r.via === 'email' || r.via === 'both' || !viaChat;
      const sendToChats = async (text: string): Promise<boolean> => {
        let any = false;
        for (const t of targets) {
          try {
            await deps.chat!.send(t, `${text}\n\n${STOP_HINT[t.channel]}`);
            any = true;
          } catch (e) {
            console.error('digest chat', r.id, t.channel, e instanceof Error ? e.message : String(e));
          }
        }
        return any;
      };
      const send = async (kind: DigestKind, period: string, build: () => Promise<{ mail: Mail; chat: string } | null>) => {
        if (!(await claim(deps.db, r.id, kind, period, now))) return;
        try {
          const content = await build();
          if (!content) {
            await release(deps.db, r.id, kind, period); // nothing to say: nothing is recorded, so a later run in the window may still have something
            return;
          }
          const chatted = viaChat ? await sendToChats(content.chat) : false;
          // Email when it was asked for, or when the chat could not be reached (an app that is down must not mean no reminder at all).
          if (viaEmail || (viaChat && !chatted && r.via === 'auto')) await deps.mailer.send(content.mail);
          out[kind] = (out[kind] ?? 0) + 1;
        } catch (e) {
          await release(deps.db, r.id, kind, period); // retried by the next hourly run while the evening lasts
          throw e;
        }
      };
      /** A reminder that only exists in chat: nothing is sent, or recorded, for someone without a chat to send it to. */
      const sendChatOnly = async (kind: DigestKind, period: string, build: () => Promise<string | null>) => {
        if (!viaChat) return;
        if (!(await claim(deps.db, r.id, kind, period, now))) return;
        try {
          const text = await build();
          if (!text || !(await sendToChats(text))) {
            await release(deps.db, r.id, kind, period);
            return;
          }
          out[kind] = (out[kind] ?? 0) + 1;
        } catch (e) {
          await release(deps.db, r.id, kind, period);
          throw e;
        }
      };
      if (evening && r.weekly && weekday === 0) {
        const monday = weekStart(today);
        await send('weekly', monday, async () => {
          const progress = await loadProgress({ data, workouts, body }, 7, today);
          if (quietWeek(progress)) return null;
          const { result } = await loadStreaks({ data, workouts, body });
          const url = unsubscribeUrl(deps.publicUrl, r.id, r.token, 'weekly');
          const streaks = { trainingWeeks: result.training.status === 'ok' ? result.training.streak.current : 0, loggingDays: result.loggingDays.current };
          return { mail: weeklyMail({ to: r.email, progress, streaks, url }), chat: chatWeekly(progress, streaks) };
        });
      }
      if (evening && r.nudge) {
        const last = await lastLogDay(deps.db, r.id);
        if (last) {
          const ago = dayNumber(today) - dayNumber(last);
          if (ago >= NUDGE_AFTER_DAYS && ago <= NUDGE_UNTIL_DAYS) {
            await send('nudge', last, async () => ({ mail: nudgeMail({ to: r.email, lastDay: last, today, daysAgo: ago, url: unsubscribeUrl(deps.publicUrl, r.id, r.token, 'nudge') }), chat: chatNudge({ lastDay: last, daysAgo: ago }) }));
          }
        }
      }
      if (morning && r.coach && weekday === 1) {
        // Monday morning, once a week: only for someone who has trainees who accepted.
        const monday = weekStart(today);
        await send('coach', monday, async () => {
          const roster = await buildRoster(new CoachingData(deps.db, r.id, workouts, new ProgramData(deps.db, r.id), () => now), today);
          return noTrainees(roster) ? null : { mail: coachMail({ to: r.email, roster, url: unsubscribeUrl(deps.publicUrl, r.id, r.token, 'coach') }), chat: chatCoach(roster) };
        });
      }
      if (morning && r.assigned) {
        const coaching = new CoachingData(deps.db, r.id, workouts, new ProgramData(deps.db, r.id), () => now);
        const oldest = addDays(today, -REMIND_OVERDUE_DAYS);
        const due = (await coaching.toDo(today)).filter((a) => a.dueOn !== null && a.dueOn >= oldest && !a.started);
        if (due.length) {
          const items = due.slice(0, 5).map((a) => ({ name: a.name, from: a.from.nickname ?? a.from.email ?? 'your coach', dueOn: a.dueOn! }));
          await send('assigned', today, async () => ({ mail: assignedMail({ to: r.email, today, url: unsubscribeUrl(deps.publicUrl, r.id, r.token, 'assigned'), items }), chat: chatAssigned({ today, items }) }));
        }
      }
      if (morning && r.morning) {
        const plans = new PlanData(deps.db, r.id);
        const coaching = new CoachingData(deps.db, r.id, workouts, new ProgramData(deps.db, r.id), () => now);
        await sendChatOnly('morning', today, async () => chatMorning(await buildToday({ data, plans, workouts, body, coaching }, new Date(now))));
      }
    } catch (e) {
      out.failed++;
      console.error('digest', r.id, e instanceof Error ? e.message : String(e));
    }
  }
  return out;
}

/** The last local day anything was logged: food, a workout or a weigh-in. */
async function lastLogDay(db: D1Database, userId: string): Promise<Day | null> {
  const r = await db
    .prepare('SELECT MAX(d) AS day FROM (SELECT MAX(day) AS d FROM food_entries WHERE user_id = ?1 UNION ALL SELECT MAX(day) FROM workouts WHERE user_id = ?1 UNION ALL SELECT MAX(day) FROM weights WHERE user_id = ?1)')
    .bind(userId)
    .first<{ day: string | null }>();
  return r?.day ?? null;
}

