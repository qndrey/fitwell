import { MIN_AGE, suggestTargets, surelyAdult, type ActivityLevel } from '@fitwell/core/domain/energy';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { CREATINE_MAX_G } from '../analytics/creatineTypes';
import type { DigestData } from '../data/digests';
import type { InjuryData } from '../data/injuries';
import { isTimeZone, todayIn } from '../data/time';
import type { Goals, UserData } from '../data/userData';
import { SETUP_GUIDE } from '../instructions';
import { json, toolError } from './result';

const ACTIVITY = ['sedentary', 'light', 'moderate', 'active', 'very_active'] as const satisfies readonly ActivityLevel[];

export function registerProfileTools(server: McpServer, deps: { data: UserData; email: string; digests: DigestData; injuries: InjuryData; /** A chat app is set up: only then are the chat reminders part of the tools (see server.ts). */ chat?: boolean }) {
  const { data, digests, injuries } = deps;
  const chat = deps.chat === true;

  server.registerTool(
    'get_profile',
    {
      title: 'Profile and goals',
      description:
        "The person's profile (time zone, units, body data, activity level, equipment, diet preferences and allergies), goals and any injuries they asked to have remembered (`injuries`: avoid what they say to avoid and offer swaps; never diagnose). " +
        'Read it at the start of a conversation and before planning meals or workouts. For a new account it also carries a short setup guide, once.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, // not read-only: a new account's first call records that the setup guide was offered
    },
    // Read-only for the person's data; on a new account's first call it records that the setup was offered.
    async () => {
      const profile = await data.profile();
      const today = todayIn(profile.timeZone);
      const result = { email: deps.email, today, profile, goals: await data.goals(), emailDigests: await digests.settings(), ...(chat ? { chatReminders: await digests.chatSettings() } : {}), injuries: await injuries.list(today) };
      if (!(await data.offerSetup())) return json(result);
      const res = json({ ...result, newAccount: true });
      return { ...res, content: [...res.content, { type: 'text', text: SETUP_GUIDE }] };
    },
  );

  const chatRemindersSchema = z
    .object({
      morning_checkin: z.boolean().optional().describe('A short message in their local morning (about 7 to 11): the day\'s goals, what is planned and what training is waiting. Only in a connected chat app'),
      deliver_via: z.enum(['auto', 'email', 'both']).optional().describe('Where the summaries and reminders go: auto (their chat app when one is connected, else email), email only, or both'),
    })
    .optional()
    .describe('Where and how the reminders reach them, and the morning check-in; only change what they asked for. They can pause every chat reminder by sending /stop in the chat');

  server.registerTool(
    'update_profile',
    {
      title: 'Update profile',
      description:
        "Changes the person's own profile: only the fields given change, the others stay. Use it only for values the person stated or confirmed in this conversation; never guess or infer sex, birth year, height, weight, activity level or allergies. " +
        (chat ? 'The profile feeds their calorie estimates, allergy warnings, workout plates and meal plans, and is never shared. Weights in kg, heights in cm. email_digests turns summaries and reminders on or off (by chat when they have a chat app connected, else by email to their own address): only when they ask for them (a weekly summary on Sunday evening, a reminder after 3 quiet days, a morning reminder when an assigned workout is due, a Monday summary of their trainees for a coach; all off by default, each email has an unsubscribe link). chat_reminders adds a morning check-in (chat only) and chooses where they go (auto, email or both). A diet list (preferences, allergies, dislikes) replaces the previous list, so send the whole list; call get_profile first when unsure what is stored.' : 'The profile feeds their calorie estimates, allergy warnings, workout plates and meal plans, and is never shared. Weights in kg, heights in cm. email_digests turns emails to their own address on or off: only when they ask for them (a weekly summary on Sunday evening, a reminder after 3 quiet days, a morning reminder when an assigned workout is due, a Monday summary of their trainees for a coach; all off by default, each email has an unsubscribe link). A diet list (preferences, allergies, dislikes) replaces the previous list, so send the whole list; call get_profile first when unsure what is stored.'),
      inputSchema: z.object({
        time_zone: z.string().refine(isTimeZone, 'An IANA time zone, e.g. "Europe/Copenhagen"').optional(),
        units: z.enum(['metric', 'imperial']).optional().describe('How to present numbers to the person; storage is always metric'),
        sex: z.enum(['female', 'male']).optional().describe('For energy estimates only'),
        birth_year: z.number().int().min(1900).max(new Date().getFullYear() - MIN_AGE, 'Fitwell is for people aged 18 and over').optional(),
        height_cm: z.number().min(100).max(250).optional(),
        weight_kg: z.number().min(30).max(300).optional(),
        activity_level: z.enum(ACTIVITY).optional(),
        equipment: z.array(z.string().max(40)).max(30).optional().describe('Equipment available for training, e.g. ["barbell","dumbbell","body only"]'),
        bar_kg: z.number().min(0).max(50).optional().describe('Weight of their barbell (default 20)'),
        plates_kg: z.array(z.number().positive().max(50)).min(1).max(12).optional().describe('Plate sizes they have (default 25, 20, 15, 10, 5, 2.5, 1.25)'),
        email_digests: z
          .object({
            weekly_review: z.boolean().optional().describe('A summary of the week by email, Sunday evening in their time zone'),
            inactivity_nudge: z.boolean().optional().describe('One gentle email after 3 days with nothing logged, in the evening'),
            coach_summary: z.boolean().optional().describe('One email on Monday morning to them as a coach: how each trainee is doing (only what the trainee shares), only when they coach someone'),
            assignment_reminder: z.boolean().optional().describe('One email in the morning when a workout a coach assigned them is due (up to 3 days overdue), only if they have not started it'),
          })
          .optional()
          .describe(chat ? 'The summaries and reminders above. They go to the person\'s connected chat app (Telegram) when there is one, else to the address they signed in with; only change what they asked for' : 'Email digests to the address they signed in with; only change what they asked for'),
        // Only when a chat app is set up: the tool list a client sees is the same as before until then.
        ...(chat ? { chat_reminders: chatRemindersSchema } : {}),
        diet: z
          .object({
            preferences: z.array(z.string().max(60)).max(20).optional(),
            allergies: z.array(z.string().max(60)).max(20).optional(),
            dislikes: z.array(z.string().max(60)).max(30).optional(),
          })
          .optional(),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (a) => {
      const profile = await data.updateProfile({
        ...(a.time_zone !== undefined && { timeZone: a.time_zone }),
        ...(a.units !== undefined && { units: a.units }),
        ...(a.sex !== undefined && { sex: a.sex }),
        ...(a.birth_year !== undefined && { birthYear: a.birth_year }),
        ...(a.height_cm !== undefined && { heightCm: a.height_cm }),
        ...(a.weight_kg !== undefined && { weightKg: a.weight_kg }),
        ...(a.activity_level !== undefined && { activityLevel: a.activity_level }),
        ...(a.equipment !== undefined && { equipment: a.equipment }),
        ...((a.bar_kg !== undefined || a.plates_kg !== undefined) && { gym: { ...(await data.profile()).gym, ...(a.bar_kg !== undefined && { barKg: a.bar_kg }), ...(a.plates_kg !== undefined && { platesKg: [...new Set(a.plates_kg)].sort((x, y) => y - x) }) } }),
        ...(a.diet !== undefined && { diet: Object.fromEntries(Object.entries(a.diet).filter(([, v]) => v !== undefined)) as never }),
      });
      const emailDigests = a.email_digests ? await digests.set({ ...(a.email_digests.weekly_review !== undefined && { weeklyReview: a.email_digests.weekly_review }), ...(a.email_digests.inactivity_nudge !== undefined && { inactivityNudge: a.email_digests.inactivity_nudge }), ...(a.email_digests.assignment_reminder !== undefined && { assignmentReminder: a.email_digests.assignment_reminder }), ...(a.email_digests.coach_summary !== undefined && { coachSummary: a.email_digests.coach_summary }) }) : await digests.settings();
      // The chat reminders are read and changed only when a chat app is set up: without one they are not in the tool, and nothing here touches their columns.
      const asked = chat ? (a as { chat_reminders?: { morning_checkin?: boolean; deliver_via?: 'auto' | 'email' | 'both' } }).chat_reminders : undefined;
      const chatReminders = !chat ? undefined : asked ? await digests.setChat({ ...(asked.morning_checkin !== undefined && { morningCheckIn: asked.morning_checkin }), ...(asked.deliver_via !== undefined && { deliverVia: asked.deliver_via }) }) : await digests.chatSettings();
      return json({ profile, emailDigests, ...(chatReminders ? { chatReminders } : {}) });
    },
  );

  server.registerTool(
    'suggest_targets',
    {
      title: 'Suggest calorie and macro targets',
      description:
        'Works out how many calories and how much protein, carbs and fat to eat a day, from the profile (sex, birth year, height, weight, activity level) with Mifflin-St Jeor and standard activity factors, ' +
        'for losing, keeping or gaining weight. With expenditure_kcal (the measured burn from get_progress or the weekly review) that number replaces the formula and the activity level is not needed. ' +
        'Nothing is saved; show the numbers and call set_goals if the person agrees. An estimate, not medical advice.',
      inputSchema: z.object({ goal: z.enum(['lose', 'maintain', 'gain']), rate_kg_per_week: z.number().min(0.1).max(1).optional(), expenditure_kcal: z.number().min(1000).max(6000).optional() }),
      annotations: { readOnlyHint: true },
    },
    async ({ goal, rate_kg_per_week, expenditure_kcal }) => {
      const p = await data.profile();
      const missing = [!p.sex && 'sex', !p.birthYear && 'birth_year', !p.heightCm && 'height_cm', !p.weightKg && 'weight_kg', !p.activityLevel && expenditure_kcal === undefined && 'activity_level'].filter(Boolean);
      if (missing.length) return toolError(`Ask for and save these profile fields first (update_profile): ${missing.join(', ')}.`);
      if (goal === 'lose' && !surelyAdult(p.birthYear!, new Date().getFullYear()))
        return toolError('Fitwell suggests no calories for losing weight to anyone who may be under 18. Do not work out a number yourself: kindly suggest talking to a doctor or dietitian.');
      const targets = suggestTargets({
        sex: p.sex!,
        ageYears: new Date().getFullYear() - p.birthYear!,
        heightCm: p.heightCm!,
        weightKg: p.weightKg!,
        activity: p.activityLevel ?? undefined,
        maintenanceKcal: expenditure_kcal,
        goal,
        rateKgPerWeek: rate_kg_per_week,
      });
      const maintenance = expenditure_kcal === undefined ? 'Mifflin-St Jeor BMR × activity factor' : 'measured expenditure as maintenance';
      return json({ goal, targets, method: `${maintenance}; 7700 kcal per kg; protein 1.6 g/kg (2.0 when losing); fat ≥ 25 % of energy` });
    },
  );

  server.registerTool(
    'set_goals',
    {
      title: 'Set goals',
      description: 'Set goals: daily calorie, protein and other macro targets, a fibre target, limits for saturated fat and added sugar, hours of sleep a night, a daily water goal, creatine to take a day, workouts per week and goal weight; only the ones given change. Use null to clear one.',
      inputSchema: z.object({
        kcal: z.number().min(800).max(6000).nullable().optional(),
        protein_g: z.number().min(0).max(500).nullable().optional(),
        carbs_g: z.number().min(0).max(1000).nullable().optional(),
        fat_g: z.number().min(0).max(400).nullable().optional(),
        workouts_per_week: z.number().int().min(0).max(14).nullable().optional(),
        goal_weight_kg: z.number().min(30).max(300).nullable().optional(),
        fiber_g: z.number().min(0).max(150).nullable().optional().describe('Daily fibre target (a minimum)'),
        sat_fat_g: z.number().min(0).max(100).nullable().optional().describe('Daily limit for saturated fat'),
        added_sugar_g: z.number().min(0).max(200).nullable().optional().describe('Daily limit for added sugar'),
        sleep_h: z.number().min(4).max(12).nullable().optional().describe('Hours of sleep to aim for a night (4 to 12); the dashboard draws it as a line. Only set it when the person asks for a sleep goal.'),
        water_ml: z.number().int().min(500).max(10000).nullable().optional().describe('Millilitres of water to drink a day; Today shows how much is left. Only set it when the person asks for a water goal.'),
        creatine_g: z.number().min(1).max(CREATINE_MAX_G).nullable().optional().describe('Grams of creatine the person takes a day. Setting it turns creatine tracking on: a button and a reminder with every food log until it is logged that day; null turns it off. Only when they ask to track it, with the amount they name: never suggest taking it or how much.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true },
    },
    async (a) => {
      const patch: Partial<Goals> = {
        ...(a.kcal !== undefined && { kcal: a.kcal }),
        ...(a.protein_g !== undefined && { proteinG: a.protein_g }),
        ...(a.carbs_g !== undefined && { carbsG: a.carbs_g }),
        ...(a.fat_g !== undefined && { fatG: a.fat_g }),
        ...(a.workouts_per_week !== undefined && { workoutsPerWeek: a.workouts_per_week }),
        ...(a.goal_weight_kg !== undefined && { goalWeightKg: a.goal_weight_kg }),
        ...(a.fiber_g !== undefined && { fiberG: a.fiber_g }),
        ...(a.sat_fat_g !== undefined && { satFatG: a.sat_fat_g }),
        ...(a.added_sugar_g !== undefined && { addedSugarG: a.added_sugar_g }),
        ...(a.sleep_h !== undefined && { sleepH: a.sleep_h }),
        ...(a.water_ml !== undefined && { waterMl: a.water_ml }),
        ...(a.creatine_g !== undefined && { creatineG: a.creatine_g }),
      };
      const goals = await data.setGoals(patch);
      // Deterministic sanity check: do the macros add up to the calorie target?
      const { kcal, proteinG, carbsG, fatG } = goals;
      const fromMacros = proteinG != null && carbsG != null && fatG != null ? proteinG * 4 + carbsG * 4 + fatG * 9 : null;
      const note = kcal != null && fromMacros != null && Math.abs(fromMacros - kcal) > kcal * 0.05 ? `The macros add up to ${Math.round(fromMacros)} kcal, not ${kcal}.` : undefined;
      return json({ goals, ...(note ? { note } : {}) });
    },
  );
}
