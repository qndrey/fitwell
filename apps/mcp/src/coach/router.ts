// Which model answers a message (T10). A small pure function, so the rules can be read, tested as a table and tuned from the reason that is logged
// for every decision. The first version leans towards the smart model when it is unsure: too much on the fast one gives worse answers, too much on
// the smart one gives the old bill, and the second is the cheaper mistake to learn from.
import type { Msg } from './types';

export type Tier = 'fast' | 'smart';

/** What the conversation remembers between turns for routing (kept with its state; absent for a conversation that has none yet). */
export interface RouteState {
  /** The last turn built or changed a plan, or read a photo: the next one is a follow-up on it ("make day 2 lighter"). */
  stayOnSmart?: boolean;
  /** The last fast turn failed: the next one goes to the smart model. */
  failedFast?: boolean;
  /** The tier that answered last, which also answers a Yes or No to what it asked. */
  lastTier?: Tier;
}

export interface RouteInput {
  /** What the person wrote (a voice note's transcript included). */
  text: string;
  hasImage: boolean;
  /** A Yes or No to a confirmation. */
  isAnswer: boolean;
  state: RouteState;
}

export interface Route {
  tier: Tier;
  /** Why, in a word or two, for the log. */
  reason: string;
}

/** Tools that mean a plan is being built or changed, an injury recorded, or a recipe worked out: the next message is probably about it too. */
export const PLANNING_TOOLS: ReadonlySet<string> = new Set([
  'save_meal_plan',
  'save_workout_template',
  'create_program',
  'assign_program',
  'assign_workout',
  'start_workout',
  'suggest_meals',
  'suggest_progression',
  'get_planning_context',
  'search_exercises',
  'add_injury',
  'end_injury',
  'save_recipe',
  'import_recipe',
]);

/** Longer than this is rarely "had 2 eggs". */
export const LONG_MESSAGE = 500;

const SMART_PATTERNS: [RegExp, string][] = [
  [/\b(meal|training|workout|diet|eating|exercise|nutrition)\s+(plan|programme|program|routine|schedule)\b|\b(program|programme|routine|split|mesocycle|periodi[sz]ation|deload|progression)\b|\b(plan|build|design|create|write|make)\s+(me\s+|us\s+)?(a|an|the|my|next)?\s*(week|workout|session|day|menu|plan)\b/i, 'planning'],
  [/\b(give|suggest|recommend|prepare|put together|come up with|need|want)\b[^.?!]{0,30}\b(workout|session|routine|menu|meal plan|plan|program|programme)\b|\bwhat (should|can|could|do) (i|we) (eat|cook|train|lift|do)\b|\bideas? for (dinner|lunch|breakfast|a snack|snacks|today)\b/i, 'asks for a suggestion'],
  [/\b(injur(y|ed|ies)|hurt(s|ing)?|pain(ful)?|sore|strain(ed)?|sprain(ed)?|tendon|tendin|surgery|rehab|physio|doctor|swollen|numb)\b/i, 'injury'],
  [/^\s*(why|how come|explain|what if|should i|is it (ok|okay|bad|safe|true)|can you explain|help me understand)\b|\bwhy (is|am|do|does|did|can't|cant|isn't|won't)\b/i, 'why'],
  [/\b(friend|coach|trainee|challenge|household|invite|kudos|nickname|share)\b/i, 'social'],
  [/\b[\w.+-]+@[\w-]+\.[\w.]+\b|\b(send|share|forward)\b[^.?!]{0,60}\b(to|with)\b/i, 'send to someone'],
  [/\b(restaurant|takeaway|take-away|takeout|take-out|eating out|ate out|dined|caf[eé]|canteen|fast food|delivery)\b/i, 'meal out'],
  [/https?:\/\//i, 'link'],
];

export function chooseTier(i: RouteInput): Route {
  if (i.state.failedFast) return { tier: 'smart', reason: 'after a failed fast turn' };
  if (i.hasImage) return { tier: 'smart', reason: 'photo' };
  // Whoever asked the question gets the answer: the tool call it waits on was made with that tier's tools.
  if (i.isAnswer) return { tier: i.state.lastTier ?? 'smart', reason: 'answer to a confirmation' };
  if (i.state.stayOnSmart) return { tier: 'smart', reason: 'follow-up on a plan or a photo' };
  if (i.text.length > LONG_MESSAGE) return { tier: 'smart', reason: 'long message' };
  for (const [re, reason] of SMART_PATTERNS) if (re.test(i.text)) return { tier: 'smart', reason };
  return { tier: 'fast', reason: 'everyday' };
}

export interface TurnSignals {
  /** A planning tool ran or was asked for. */
  usedPlanning: boolean;
  /** Tool calls that came back as errors. */
  failedCalls: number;
}

/** What a finished turn did, from the messages it added: used to decide how the next one is routed. */
/** Tools that record a session that already happened. */
const LOGGING_TOOLS: ReadonlySet<string> = new Set(['log_past_workout', 'log_session']);

export function signalsFrom(added: Msg[]): TurnSignals {
  let usedPlanning = false;
  let loggedWorkout = false;
  let failedCalls = 0;
  for (const m of added) {
    for (const b of m.content) {
      if (b.type === 'tool_use' && PLANNING_TOOLS.has(b.name)) usedPlanning = true;
      if (b.type === 'tool_use' && LOGGING_TOOLS.has(b.name)) loggedWorkout = true;
      if (b.type === 'tool_result' && b.isError) failedCalls++;
    }
  }
  // Looking an exercise up to log a session that was already done is not planning: the next message is not a follow-up on a plan.
  return { usedPlanning: usedPlanning && !loggedWorkout, failedCalls };
}

/** Two failed tool calls in one fast turn: it is out of its depth. */
export const FAILED_CALLS_BEFORE_ESCALATING = 2;

/** The state to keep after a turn that ended normally. */
export function nextRouteState(tier: Tier, added: Msg[], hadImage: boolean, handedOver: boolean): RouteState {
  const s = signalsFrom(added);
  return {
    stayOnSmart: s.usedPlanning || hadImage || handedOver,
    failedFast: tier === 'fast' && s.failedCalls >= FAILED_CALLS_BEFORE_ESCALATING,
    lastTier: tier,
  };
}
