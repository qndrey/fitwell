// The coach's tools are the MCP server's own: an MCP client connected in-process to createServer(...) for the signed-in person, the way
// tests/support/mcp.ts does it. Tool rules, roles (withRoles), allergy checks and the setup guide all come along unchanged.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { isMiniAppView, LIFT_QUERY_MAX, MINI_APP_VIEW_NAMES, MINI_APP_VIEWS } from '../app/views';
import type { ViewRequest } from '../channels/types';
import { createServer, type ServerDeps } from '../server';
import type { CoachTool } from './types';

/** Left out of chat: removing an account is for Claude or the support email (decision 4 in the plan), and the chat is already connected. */
export const CHAT_EXCLUDED = new Set(['delete_my_account', 'connect_chat_app']);

/**
 * Tools that act on, share with or answer for another person. destructiveHint alone does not cover them (accepting a friend or
 * sending an item is not an overwrite), and a prompt-injected message must not be able to do them without a yes.
 */
export const CROSSES_USERS = /^(accept_|decline_|assign_|invite_|offer_|send_|request_|cancel_|leave_|remove_friend$|end_coaching$|propose_targets$|answer_coach_targets$|create_challenge$|set_sharing$|set_coaching_sharing$|set_household_portion$|use_household_plan$)/;

/**
 * Open-world tools that only read from one fixed host (Open Food Facts) and so do not need a yes. Any other tool that reaches outside Fitwell
 * asks, read-only or not: import_recipe opens whatever address it is given, and under a prompt injection that address could carry data out.
 */
export const FIXED_HOST_READS = new Set(['search_foods', 'lookup_barcode']);

/**
 * What the fast model may use (T10): about 25 tools for everyday logging and questions, instead of all 100 or so. Fewer tools is also a smaller
 * prompt on every turn, which is most of the cost (see the plan). Anything outside it goes to the smart model, by the routing rules or by hand_over.
 */
export const FAST_TOOLS: ReadonlySet<string> = new Set([
  'get_profile', 'update_profile', 'set_goals', 'suggest_targets',
  'search_foods', 'log_food', 'get_food_log', 'edit_food_entry', 'delete_item', 'lookup_barcode', 'save_custom_food', 'get_recipes', 'log_planned_meal', 'get_meal_plan',
  'log_body', 'log_cardio', 'log_past_workout', 'log_session', 'search_exercises', 'get_workout_history', 'list_workout_templates',
  'get_progress', 'get_streaks', 'set_streak_freeze', 'show_today',
]);

/** A tool result is cut here: a view's JSON can be large, and everything the coach reads is paid for again on every later round. */
export const MAX_RESULT_CHARS = 40_000;

export interface Toolbox {
  tools: CoachTool[];
  /** The views the coach asked to offer since the last call (open_view), each once; the reply carries them as buttons. */
  takeViews(): ViewRequest[];
  /** `data` is the tool's structured result, for code that reads it instead of a model (the plain commands). */
  run(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean; data?: Record<string, unknown> }>;
  close(): Promise<void>;
}

interface ListedTool {
  name: string;
  description?: string;
  inputSchema: unknown;
  annotations?: { destructiveHint?: boolean; openWorldHint?: boolean; readOnlyHint?: boolean };
  _meta?: Record<string, unknown>;
}

/** Tools that only a view's own page calls (visibility ['app']): the coach has no view to call them from. */
function appOnly(t: ListedTool): boolean {
  const ui = t._meta?.ui as { visibility?: unknown } | undefined;
  return Array.isArray(ui?.visibility) && ui.visibility.length > 0 && !ui.visibility.includes('model');
}

/** At most this many buttons under one reply. */
export const MAX_VIEW_BUTTONS = 3;

/** The views the coach may offer. The workout player is not one of them: it starts from /workout, with a workout chosen. */
const COACH_VIEW_NAMES = MINI_APP_VIEW_NAMES.filter((v) => v !== 'workout');

const OPEN_VIEW: CoachTool = {
  name: 'open_view',
  description:
    'Puts a button under your reply that opens one of the person\'s Fitwell views inside this chat: today (the day so far, the plan, the training), dashboard (progress charts), review (the weekly review), meal_plan (the week\'s meals), week (the week\'s workouts, meals and shopping), shopping (the shopping list), muscles (the muscle map) or lift (strength progress for one exercise: give exercise). ' +
    'Use it when a view shows more than words can, after you have said the two or three things that matter. One or two buttons at most. Do not describe the view; say that the button is there.',
  inputSchema: { type: 'object', properties: { view: { type: 'string', enum: COACH_VIEW_NAMES }, exercise: { type: 'string', maxLength: LIFT_QUERY_MAX, description: 'For lift: the exercise by name, e.g. "bench press"' } }, required: ['view'], additionalProperties: false },
  destructive: false,
  openWorld: false,
  crossesUsers: false,
  needsConfirmation: false,
};

const HAND_OVER: CoachTool = {
  name: 'hand_over',
  description:
    'Use this when the message needs something your tools cannot do (planning a workout or a week of meals, a program, an injury, friends or coaching, anything you have no tool for), or when you are not sure you can answer it well. ' +
    'It passes the whole message on to the senior coach, who has more tools and carries on from here. Say nothing else when you use it.',
  inputSchema: { type: 'object', properties: { reason: { type: 'string', maxLength: 200, description: 'In a few words: what is needed' } }, additionalProperties: false },
  destructive: false,
  openWorld: false,
  crossesUsers: false,
  needsConfirmation: false,
};

export interface ToolboxOptions {
  /** The app can open a view (Telegram's Mini App), so the coach is given open_view. */
  views?: boolean;
  /** Only these tools (the fast tier, FAST_TOOLS). */
  only?: ReadonlySet<string>;
  /** Give the coach hand_over: it is on the fast tier, and passes a turn on to the smart one. */
  handOver?: boolean;
  /** Also the tools that only a view's own buttons call (today_add_water and the like): for plain commands run by code, never for a model. */
  appTools?: boolean;
}

export async function toolboxFor(deps: ServerDeps, options: ToolboxOptions = {}): Promise<Toolbox> {
  const handler = createMcpHandler(() => createServer(deps));
  const client = new Client({ name: 'fitwell-coach', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://coach.internal/mcp'), { fetch: (input, init) => handler.fetch(new Request(input, init)) }));
  const listed = (await client.listTools()).tools as ListedTool[];
  // Sorted by name: the model's cached prefix starts with this list, so it must come out identical every time.
  const tools: CoachTool[] = listed
    .filter((t) => !CHAT_EXCLUDED.has(t.name) && (options.appTools || !appOnly(t)) && (!options.only || options.only.has(t.name)))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((t) => {
      const destructive = t.annotations?.destructiveHint === true;
      const openWorld = t.annotations?.openWorldHint === true && !FIXED_HOST_READS.has(t.name);
      const crossesUsers = CROSSES_USERS.test(t.name);
      return { name: t.name, description: t.description ?? '', inputSchema: t.inputSchema as Record<string, unknown>, destructive, openWorld, crossesUsers, needsConfirmation: destructive || openWorld || crossesUsers };
    });
  if (options.views) tools.push(OPEN_VIEW);
  if (options.handOver) tools.push(HAND_OVER);
  tools.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const allowed = new Set(tools.map((t) => t.name));
  let views: ViewRequest[] = [];
  return {
    tools,
    takeViews() {
      const out = views;
      views = [];
      return out;
    },
    async run(name, args) {
      if (name === 'open_view' && options.views) {
        const view = args.view;
        if (!isMiniAppView(view) || view === 'workout') return { text: `There is no view called ${String(view)}.`, isError: true };
        const query = typeof args.exercise === 'string' ? args.exercise.trim().slice(0, LIFT_QUERY_MAX) : '';
        if (view === 'lift' && !query) return { text: 'Say which exercise (the exercise argument) for the lift view.', isError: true };
        if (views.length >= MAX_VIEW_BUTTONS) return { text: `Only ${MAX_VIEW_BUTTONS} buttons fit under one reply.`, isError: true };
        if (!views.some((v) => v.view === view && v.query === (view === 'lift' ? query : undefined))) views.push({ view, ...(view === 'lift' ? { query } : {}) });
        return { text: `The button for ${MINI_APP_VIEWS[view].label} will be shown under your reply. Say it is there; do not describe what is in it.`, isError: false };
      }
      // The loop stops at hand_over before running anything; this is only for a call that gets here some other way.
      if (name === 'hand_over' && options.handOver) return { text: 'Handed over to the senior coach.', isError: false };
      if (!allowed.has(name)) return { text: `There is no tool called ${name}.`, isError: true };
      const res = await client.callTool({ name, arguments: args });
      let text = ((res.content ?? []) as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
      if (text.length > MAX_RESULT_CHARS) text = `${text.slice(0, MAX_RESULT_CHARS)}\n[Cut: the result was longer than the coach can read. Ask for a narrower range.]`;
      return { text, isError: res.isError === true, ...(res.structuredContent ? { data: res.structuredContent as Record<string, unknown> } : {}) };
    },
    async close() {
      await client.close();
    },
  };
}
