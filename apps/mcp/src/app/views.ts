// The views a chat app can open (Telegram Mini App, T7). Pure data, imported by the server and by the page's browser bundle (ui/miniapp), so the
// two cannot disagree about which tool opens a view and which tools its buttons may call.

export interface MiniAppView {
  /** On the button. */
  label: string;
  /** The tool that opens it in Claude, with its default arguments. */
  tool: string;
  args: Record<string, unknown>;
  uri: string;
  /** The tools the view calls from its own buttons (and to refresh itself). Nothing else is reachable from the page. */
  tools: readonly string[];
}

export const MINI_APP_VIEWS = {
  today: { label: 'Today', tool: 'show_today', args: {}, uri: 'ui://fitwell/today.html', tools: ['get_today_data', 'today_eat_planned', 'today_quick_add', 'today_add_water', 'today_log_creatine', 'today_find_barcode', 'today_log_barcode'] },
  dashboard: { label: 'Dashboard', tool: 'show_dashboard', args: { days: 90 }, uri: 'ui://fitwell/dashboard.html', tools: ['get_dashboard_data'] },
  review: { label: 'Weekly review', tool: 'show_weekly_review', args: {}, uri: 'ui://fitwell/review.html', tools: ['get_review_data'] },
  meal_plan: { label: 'Meal plan', tool: 'show_meal_plan', args: {}, uri: 'ui://fitwell/mealplan.html', tools: ['get_meal_plan_data', 'plan_eat_meal', 'plan_swap_recipe', 'plan_copy_meal', 'plan_repeat_day'] },
  week: { label: 'Week plan', tool: 'show_week', args: {}, uri: 'ui://fitwell/week.html', tools: ['get_week_data', 'set_grocery_checked'] },
  shopping: { label: 'Shopping list', tool: 'show_grocery_list', args: {}, uri: 'ui://fitwell/shopping.html', tools: ['set_grocery_checked'] },
  muscles: { label: 'Muscle map', tool: 'show_muscle_map', args: { weeks: 4 }, uri: 'ui://fitwell/exercise.html', tools: ['get_muscle_map'] },
  lift: { label: 'Lift progress', tool: 'show_lift_progress', args: {}, uri: 'ui://fitwell/lift.html', tools: [] },
  // The workout player. What it starts comes in the address (see workoutStartArgs); the tools are the ones the player calls itself, all on the person's own workout.
  workout: {
    label: 'Workout',
    tool: 'start_workout',
    args: {},
    uri: 'ui://fitwell/workout.html',
    tools: ['get_workout', 'set_rest', 'log_set', 'log_cardio_block', 'set_exercise_note', 'finish_workout', 'get_exercise_guide', 'get_substitutes', 'swap_exercise', 'add_set', 'find_exercises_to_add', 'add_to_workout', 'remove_from_workout', 'move_exercise'],
  },
} as const satisfies Record<string, MiniAppView>;

export type MiniAppViewName = keyof typeof MINI_APP_VIEWS;
export const MINI_APP_VIEW_NAMES = Object.keys(MINI_APP_VIEWS) as [MiniAppViewName, ...MiniAppViewName[]];
export const isMiniAppView = (v: unknown): v is MiniAppViewName => typeof v === 'string' && Object.prototype.hasOwnProperty.call(MINI_APP_VIEWS, v);

/** Every tool a Mini App session can reach: the views' own, and what opens each. A session has no others. */
export const MINI_APP_TOOLS: ReadonlySet<string> = new Set(Object.values(MINI_APP_VIEWS).flatMap((v) => [v.tool, ...v.tools]));

/** The lift view needs an exercise by name: it comes in the address (?q=) and is as short as the tool allows. */
export const LIFT_QUERY_MAX = 100;

/** Which workout the workout view starts: a saved one, the next session of the program, or one a coach assigned. */
export type WorkoutStart = { template: string } | { assignment: string } | { program: true };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The parameters of the address for a workout start (`&template=<id>`, `&assignment=<id>` or `&program=1`). */
export function workoutStartQuery(start: WorkoutStart): string {
  if ('template' in start) return `&template=${encodeURIComponent(start.template)}`;
  if ('assignment' in start) return `&assignment=${encodeURIComponent(start.assignment)}`;
  return '&program=1';
}

/** What an address asks start_workout for, or null when it names no workout (or a malformed id: nothing else is ever sent on from the address). */
export function workoutStartArgs(params: URLSearchParams): Record<string, unknown> | null {
  const template = params.get('template');
  if (template) return UUID.test(template) ? { template_id: template } : null;
  const assignment = params.get('assignment');
  if (assignment) return UUID.test(assignment) ? { assignment_id: assignment } : null;
  return params.get('program') === '1' ? { program: true } : null;
}
