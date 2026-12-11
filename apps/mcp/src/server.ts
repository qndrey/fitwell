import type { OffClient } from '@fitwell/core/off/client';
import { McpServer } from '@modelcontextprotocol/server';
import { BodyData } from './data/bodyData';
import { ReviewNotesData } from './data/reviewNotes';
import { PlanData } from './data/planData';
import { UserData } from './data/userData';
import type { User } from './data/users';
import { WorkoutData } from './data/workoutData';
import { SERVER_INSTRUCTIONS, withRoles } from './instructions';
import { registerAccountTools } from './tools/account';
import { registerCookTools } from './tools/cook';
import { registerDeleteTool } from './tools/deleteItem';
import type { Mailer } from './auth/mailer';
import { registerInviteTools } from './tools/invites';
import { registerMemberInviteTools } from './tools/memberInvites';
import { exportInvites } from './data/memberInvites';
import { registerReviewTools } from './tools/review';
import { registerShoppingTools } from './tools/shopping';
import { registerCelebrationTools } from './tools/celebration';
import { registerFriendTools } from './tools/friends';
import { registerChallengeTools } from './tools/challenges';
import { registerHouseholdTools } from './tools/household';
import { registerCoachingTools } from './tools/coaching';
import { CoachingData } from './data/coaching';
import { registerProgramTools } from './tools/programs';
import { registerInjuryTools } from './tools/injuries';
import { registerMealPlanTools } from './tools/mealPlan';
import { registerTodayTools } from './tools/today';
import { registerStreakTools } from './tools/streaks';
import { FriendsData } from './data/friends';
import { ChallengeData } from './data/challenges';
import { HouseholdData } from './data/households';
import { ProgramData } from './data/programs';
import { InjuryData } from './data/injuries';
import { NicknameData } from './data/nicknames';
import { TransfersData } from './data/transfers';
import { DigestData } from './data/digests';
import { CrewData } from './data/crew';
import { registerCrewTools } from './tools/crew';
import { registerTransferTools } from './tools/transfers';
import { AchievementsData } from './data/achievements';
import { registerBodyTools } from './tools/body';
import { registerDashboardTools } from './tools/dashboard';
import { registerMuscleTools } from './tools/muscles';
import { registerLiftTools } from './tools/lift';
import { registerExerciseTools } from './tools/exercises';
import { registerFoodLogTools } from './tools/foodLog';
import { registerFoodTools } from './tools/foods';
import { registerImportTools } from './tools/import';
import { registerPlanningTools } from './tools/planning';
import { registerRecipeTools } from './tools/recipes';
import { registerChatTools } from './tools/chat';
import { registerProfileTools } from './tools/profile';
import { registerWorkoutTools } from './tools/workout';

/**
 * The server as the register* functions see it, with every tool outside `allowed` skipped: it is never registered, so it cannot be listed or called.
 * (Resources, which are only the views' static pages, are all kept.)
 */
function restrictTools(target: McpServer, allowed: ReadonlySet<string>): McpServer {
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'registerTool') return (name: string, ...rest: unknown[]) => (allowed.has(name) ? (t.registerTool as (...a: unknown[]) => unknown).call(t, name, ...rest) : undefined);
      const v: unknown = Reflect.get(t, prop, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

export interface ServerDeps {
  off: OffClient;
  db: D1Database;
  /** The public origin, for links the server gives out (backup import). */
  publicUrl: string;
  /** The signed-in person, from the verified OAuth token. */
  user: Pick<User, 'id' | 'email'>;
  deleteAccount: () => Promise<void>;
  /** Opens recipe web pages; the global fetch in the Worker. */
  fetch?: typeof fetch;
  /** The owner of this server also gets the owner's invitation tools (list_invitations, add_invitation, remove_invitation). */
  isAdmin?: boolean;
  /** The directory reviewers' demo account, which may not send invitations (send_friend_invite). */
  isReviewer?: boolean;
  /** Sends the invitation emails of send_friend_invite. */
  mailer?: Mailer;
  /** Where people can reach the owner; named in the invitation email. */
  contact?: string;
  /** Only these tools are registered (the Mini App endpoint, src/app): a page opened from a chat reaches nothing else. */
  onlyTools?: ReadonlySet<string>;
  /** The Telegram bot's @name, for the link connect_chat_app gives out. Without it the tool is not offered at all. */
  telegramBot?: string;
  /** The chat reminder settings are part of get_profile and update_profile. Default: when a Telegram bot is set up. The coach in chat sets it, whatever the bot. */
  chatApps?: boolean;
}

/** A fresh server per request (stateless serving); module-level caches keep the datasets warm between requests. */
export async function createServer(deps: ServerDeps): Promise<McpServer> {
  const full = new McpServer({ name: 'fitwell', title: 'Fitwell', version: '0.2.0' }, { instructions: SERVER_INSTRUCTIONS });
  const mcp = deps.onlyTools ? restrictTools(full, deps.onlyTools) : full;
  const data = new UserData(deps.db, deps.user.id);
  const workouts = new WorkoutData(deps.db, deps.user.id);
  const body = new BodyData(deps.db, deps.user.id);
  const plans = new PlanData(deps.db, deps.user.id);
  const reviewNotes = new ReviewNotesData(deps.db, deps.user.id);
  const achievements = new AchievementsData(deps.db, deps.user.id);
  const friends = new FriendsData(deps.db, deps.user.id);
  const nicknames = new NicknameData(deps.db, deps.user.id);
  const transfers = new TransfersData(deps.db, deps.user.id, workouts, plans, Date.now, async () => (await data.profile()).diet);
  const digests = new DigestData(deps.db, deps.user.id);
  const crew = new CrewData(deps.db, deps.user.id);
  const injuries = new InjuryData(deps.db, deps.user.id);
  const households = new HouseholdData(deps.db, deps.user.id);
  const programs = new ProgramData(deps.db, deps.user.id);
  const coaching = new CoachingData(deps.db, deps.user.id, workouts, programs);
  const challenges = new ChallengeData(deps.db, deps.user.id);
  // The tools Claude reads before planning or advising answer with the role to take (src/instructions/*.md).
  const server = withRoles(mcp, {
    trainer: ['search_exercises', 'list_workout_templates', 'suggest_progression', 'get_workout_history', 'show_muscle_map'],
    nutritionist: ['suggest_targets', 'get_planning_context', 'suggest_meals', 'get_food_log', 'get_meal_plan'],
    progressCoach: ['get_progress', 'show_weekly_review', 'show_dashboard', 'get_streaks'],
  });
  registerProfileTools(server, { data, email: deps.user.email, digests, injuries, chat: deps.chatApps ?? Boolean(deps.telegramBot) });
  registerInjuryTools(server, { data, injuries });
  registerFoodTools(server, { off: deps.off, data });
  registerFoodLogTools(server, { off: deps.off, data, plans });
  registerAccountTools(server, { data, extraExport: async () => ({ ...(await workouts.exportAll()), ...(await body.exportAll()), ...(await plans.exportAll()), ...(await reviewNotes.exportAll()), ...(await achievements.exportAll()), ...(await friends.exportAll()), ...(await transfers.exportAll()), ...(await crew.exportAll()), ...(await injuries.exportAll()), ...(await households.exportAll()), ...(await programs.exportAll()), ...(await challenges.exportAll()), ...(await coaching.exportAll()), emailDigests: await digests.settings(), ...(await exportInvites(deps.db, deps.user.id)) }), email: deps.user.email, deleteAccount: deps.deleteAccount });
  await registerExerciseTools(server, { data, injuries });
  await registerWorkoutTools(server, { data, workouts, injuries, programs, coaching });
  registerProgramTools(server, { programs, workouts });
  registerChallengeTools(server, { challenges });
  registerBodyTools(server, { data, workouts, body });
  registerRecipeTools(server, { off: deps.off, data, plans, fetch: deps.fetch ?? fetch, userAgent: 'Fitwell/0.3 (+https://mcp.fitwell.fyi)' });
  registerPlanningTools(server, { off: deps.off, data, plans, households });
  registerHouseholdTools(server, { households, plans });
  registerShoppingTools(server, { off: deps.off, data, plans, households });
  registerCookTools(server, { off: deps.off, data, plans });
  registerImportTools(server, { db: deps.db, userId: deps.user.id, publicUrl: deps.publicUrl });
  registerDashboardTools(server, { data, workouts, body });
  registerMuscleTools(server, { data, workouts });
  await registerLiftTools(server, { data, workouts });
  registerReviewTools(server, { data, workouts, body, plans, notes: reviewNotes });
  registerStreakTools(server, { data, workouts, body, achievements });
  registerCelebrationTools(server, { data, workouts, body, achievements });
  registerDeleteTool(server, { data, workouts, body, plans, injuries });
  registerTodayTools(server, { data, plans, workouts, body, coaching });
  registerMealPlanTools(server, { data, plans, households });
  registerFriendTools(server, friends, nicknames);
  registerTransferTools(server, transfers);
  registerCoachingTools(server, coaching, data);
  registerCrewTools(server, { data, crew });
  // Chat features are part of the tool list only where a chat app is set up: a client (ChatGPT's listing, Claude's) sees exactly the tools and the
  // descriptions it was approved with until then, and nothing reads the chat columns of the database before their migration is applied.
  if (deps.telegramBot) registerChatTools(server, { db: deps.db, userId: deps.user.id, telegramBot: deps.telegramBot });
  registerMemberInviteTools(server, { db: deps.db, userId: deps.user.id, isAdmin: deps.isAdmin === true, isReviewer: deps.isReviewer, publicUrl: deps.publicUrl, mailer: deps.mailer, contact: deps.contact });
  if (deps.isAdmin) registerInviteTools(server, { db: deps.db, ownEmail: deps.user.email });
  return mcp;
}
