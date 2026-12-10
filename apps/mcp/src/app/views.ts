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
  today: { label: 'Today', tool: 'show_today', args: {}, uri: 'ui://fitwell/today.html', tools: ['get_today_data', 'today_eat_planned', 'today_quick_add', 'today_add_water'] },
  dashboard: { label: 'Dashboard', tool: 'show_dashboard', args: { days: 90 }, uri: 'ui://fitwell/dashboard.html', tools: ['get_dashboard_data'] },
  review: { label: 'Weekly review', tool: 'show_weekly_review', args: {}, uri: 'ui://fitwell/review.html', tools: ['get_review_data'] },
  meal_plan: { label: 'Meal plan', tool: 'show_meal_plan', args: {}, uri: 'ui://fitwell/mealplan.html', tools: ['get_meal_plan_data', 'plan_eat_meal', 'plan_swap_recipe', 'plan_copy_meal', 'plan_repeat_day'] },
  muscles: { label: 'Muscle map', tool: 'show_muscle_map', args: { weeks: 4 }, uri: 'ui://fitwell/exercise.html', tools: ['get_muscle_map'] },
  lift: { label: 'Lift progress', tool: 'show_lift_progress', args: {}, uri: 'ui://fitwell/lift.html', tools: [] },
} as const satisfies Record<string, MiniAppView>;

export type MiniAppViewName = keyof typeof MINI_APP_VIEWS;
export const MINI_APP_VIEW_NAMES = Object.keys(MINI_APP_VIEWS) as [MiniAppViewName, ...MiniAppViewName[]];
export const isMiniAppView = (v: unknown): v is MiniAppViewName => typeof v === 'string' && Object.prototype.hasOwnProperty.call(MINI_APP_VIEWS, v);

/** Every tool a Mini App session can reach: the views' own, and what opens each. A session has no others. */
export const MINI_APP_TOOLS: ReadonlySet<string> = new Set(Object.values(MINI_APP_VIEWS).flatMap((v) => [v.tool, ...v.tools]));

/** The lift view needs an exercise by name: it comes in the address (?q=) and is as short as the tool allows. */
export const LIFT_QUERY_MAX = 100;
