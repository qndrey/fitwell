import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import type { WeekData } from '../../src/analytics/weekTypes';
import { h, type Child } from '../shared/dom';
import { APP_CAPABILITIES, installFullscreen } from '../shared/fullscreen';
import { icon } from '../shared/icons';
import { moment, waiting } from '../shared/moment';
import { bag, dumbbell, utensils } from '../shared/paperIcons';
import { picture } from '../shared/picture';
import { bench, chef, type Picture } from '../shared/pictures';
import { hasChat } from '../shared/chat';

type Tab = 'training' | 'meals' | 'shopping';
const TABS: [Tab, string, Picture][] = [['training', 'Workouts', dumbbell], ['meals', 'Meals', utensils], ['shopping', 'Shopping', bag]];

const state = { data: null as WeekData | null, tab: 'training' as Tab, busy: false, error: '', pastOpen: new Set<string>() };
const root = document.getElementById('app')!;
const app = new App({ name: 'Fitwell week plan', version: '0.1.0' }, APP_CAPABILITIES, { autoResize: true });

const date = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const ask = (label: string, text: string): Child =>
  hasChat(app) && h('button', { type: 'button', className: 'quiet action ask', onclick: () => void app.sendMessage({ role: 'user', content: [{ type: 'text', text }] }).catch(() => undefined) }, label);

async function switchWeek(week: string) {
  if (state.busy || state.data?.weekStart === week) return;
  state.busy = true;
  state.error = '';
  draw();
  try {
    const res = await app.callServerTool({ name: 'get_week_data', arguments: { week_start: week } });
    const data = (res.structuredContent as { week?: WeekData } | undefined)?.week;
    if (res.isError || !data) throw new Error('no data');
    state.data = data;
  } catch {
    state.error = 'Could not load that week. Try again.';
  }
  state.busy = false;
  draw();
}

/** Ticks at once and tells the server; if that fails the tick is undone and the person is told. */
async function toggle(d: WeekData, item: { key: string; checked: boolean }) {
  item.checked = !item.checked;
  state.error = '';
  draw();
  try {
    const res = await app.callServerTool({ name: 'set_grocery_checked', arguments: { week_start: d.weekStart, key: item.key, checked: item.checked, ...(d.shopping?.household ? { household: true } : {}) } });
    if (res.isError) throw new Error('rejected');
  } catch {
    item.checked = !item.checked;
    state.error = 'Could not save that tick. Try again.';
    draw();
  }
}

function training(d: WeekData): Child[] {
  const { program, saved, done } = d.training;
  // A program has no weekdays: next week shows where it stands now, with nothing done or started yet.
  const ahead = d.weekStart > d.weeks[0];
  return [
    ahead && program && h('p', { className: 'muted small' }, 'A program runs session by session. These are the sessions you are on now.'),
    program &&
      h(
        'section',
        { className: 'card', 'aria-label': 'Program' },
        h('h2', {}, `${program.name} · week ${program.week} of ${program.weeks}${program.deload ? ' · deload' : ''}`),
        program.finished && h('p', { className: 'muted small' }, 'This program is finished.'),
        ...program.sessions.map((s) =>
          h('div', { className: 'block' }, h('p', { className: 'row' }, h('span', {}, h('strong', {}, `${s.label}: ${s.name}`)), h('span', { className: 'muted small' }, ahead ? '' : s.status === 'done' ? '✓ done' : s.status === 'next' ? 'up next' : '')), h('p', { className: 'muted small' }, s.exercises.join(' · '))),
        ),
        !program.finished && !ahead && ask('Start the next session', 'Start the next session of my program.'),
      ),
    !program &&
      saved.length > 0 &&
      h('section', { className: 'card', 'aria-label': 'Saved workouts' }, h('h2', {}, 'Saved workouts'), ...saved.map((t) => h('div', { className: 'block' }, h('p', {}, h('strong', {}, t.name)), h('p', { className: 'muted small' }, t.exercises.join(' · ')), ask(`Start ${t.name}`, `Start my saved workout "${t.name}".`)))),
    !program && saved.length === 0 && moment(bench, 'I kept the bench warm.', h('p', { className: 'muted' }, 'No workout plan yet.')),
    !program && ask('Plan my training week', 'Plan my training for this week.'),
    !ahead && h(
      'section',
      { className: 'card', 'aria-label': 'Done this week' },
      h('h2', {}, 'Done this week'),
      done.length === 0 && h('p', { className: 'muted small' }, 'Nothing yet.'),
      ...done.map((w) => h('p', { className: 'block row' }, h('span', {}, `${w.weekday} · ${w.name}`), h('span', { className: 'muted small' }, w.minutes === null ? '' : `${w.minutes} min`))),
    ),
  ];
}

function meals(d: WeekData): Child[] {
  const m = d.meals;
  if (!m) return [moment(chef, 'Nothing in the pot.', h('p', { className: 'muted' }, 'No meal plan for this week.')), ask('Plan my meals', `Plan my meals for the week of ${d.weekStart}.`)];
  return [
    // An allergy is a warning; a dislike is only worth knowing.
    ...m.warnings.map((w) => (w.startsWith('ALLERGY') ? h('p', { className: 'warning small', role: 'alert' }, w) : h('p', { className: 'muted small' }, w))),
    d.batch.length > 0 &&
      h('section', { className: 'card', 'aria-label': 'Meal prep' }, h('h2', {}, 'Meal prep: cook once'), ...d.batch.map((b) => h('div', { className: 'block' }, h('p', {}, h('strong', {}, b.recipe), ` · ${b.servings} servings`), h('p', { className: 'muted small' }, b.meals.length > 3 ? `For ${b.meals.length} meals` : b.meals.join(', '))))),
    ...m.days.map((day) => {
      const label = `${day.weekday} ${date(day.day, { day: 'numeric', month: 'short' })}${day.day === d.today ? ' · today' : ''}`;
      const total = day.totals ? `${Math.round(day.totals.kcal).toLocaleString('en-US')} kcal · ${Math.round(day.totals.protein)} g protein` : '';
      const list = h('ul', {}, ...day.meals.map((x) => h('li', { className: 'block row' }, h('span', {}, `${x.logged ? '✓ ' : ''}${x.name}`, h('span', { className: 'muted small' }, ` · ${x.slot}`)), h('span', { className: 'muted small' }, `${Math.round(x.kcal).toLocaleString('en-US')} kcal`))));
      const none = day.meals.length === 0 && h('p', { className: 'muted small' }, 'Nothing planned.');
      if (day.day >= d.today) return h('section', { className: 'card', 'aria-label': day.weekday }, h('p', { className: 'row' }, h('span', {}, h('strong', {}, label)), h('span', { className: 'muted small' }, total)), list, none);
      const fold = h('details', { className: 'pastday', open: state.pastOpen.has(day.day) }, h('summary', {}, h('span', {}, label), h('span', { className: 'muted small' }, `${day.meals.filter((x) => x.logged).length} of ${day.meals.length} logged`)), list, none);
      fold.addEventListener('toggle', () => (fold.open ? state.pastOpen.add(day.day) : state.pastOpen.delete(day.day)));
      return fold;
    }),
  ];
}

function shopping(d: WeekData): Child[] {
  const s = d.shopping;
  if (!s) return [h('p', { className: 'muted' }, 'No shopping list: there is no meal plan for this week.')];
  const all = s.sections.flatMap((x) => x.items);
  return [
    h('p', {}, h('strong', {}, all.every((i) => i.checked) && all.length ? 'All done' : `${all.filter((i) => !i.checked).length} left`), h('span', { className: 'muted small' }, ` of ${all.length} items`)),
    ...s.sections.map((sec) =>
      h(
        'section',
        { className: 'card', 'aria-label': sec.aisle },
        h('h2', {}, sec.aisle),
        h('div', {}, ...sec.items.map((i) => h('button', { type: 'button', className: 'item', role: 'checkbox', 'aria-checked': String(i.checked), 'data-key': i.key, onclick: () => void toggle(d, i) }, h('span', { className: 'box', 'aria-hidden': 'true' }, i.checked && icon('check')), h('span', { className: 'what' }, i.name, i.cooked && h('span', { className: 'muted small' }, ' (cooked weight)')), h('span', { className: 'amount' }, i.buy)))),
      ),
    ),
    ...s.notes.map((n) => h('p', { className: 'muted small' }, n)),
  ];
}

function draw() {
  const d = state.data;
  if (!d) {
    root.replaceChildren(waiting(state.error, 'Loading your week…'));
    return;
  }
  const focus = document.activeElement?.getAttribute('data-key');
  const [thisWeek, next] = d.weeks;
  const pressed = (label: string, on: boolean, key: string, onclick: () => void) => h('button', { type: 'button', className: 'quiet', 'aria-pressed': String(on), 'data-key': key, onclick }, label);
  const parts: Child[] = [
    h('header', {}, h('h1', {}, `Week of ${date(d.weekStart, { day: 'numeric', month: 'short' })}`), h('div', { className: 'choices', role: 'group', 'aria-label': 'Week' }, pressed('This week', d.weekStart === thisWeek, 'this-week', () => void switchWeek(thisWeek)), pressed('Next week', d.weekStart === next, 'next-week', () => void switchWeek(next)))),
    h('div', { className: 'choices tabs', role: 'group', 'aria-label': 'Section' }, ...TABS.map(([tab, label, paper]) => {
      const button = pressed(label, state.tab === tab, `tab-${tab}`, () => ((state.tab = tab), draw()));
      button.prepend(picture(paper, 'papericon'));
      return button;
    })),
    state.busy && h('p', { className: 'muted small', role: 'status' }, 'Loading…'),
    state.error && h('p', { className: 'error small', role: 'alert' }, state.error),
    ...(state.tab === 'training' ? training(d) : state.tab === 'meals' ? meals(d) : shopping(d)),
  ];
  root.replaceChildren(...parts.filter((p): p is Node | string => p !== null && p !== false && p !== undefined && p !== ''));
  if (focus) root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}

function applyHost(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

app.ontoolresult = (result) => {
  const data = (result.structuredContent as { week?: WeekData } | undefined)?.week;
  if (data) state.data = data;
  else if (result.isError) state.error = 'The week could not be opened. Your agent will explain why.';
  draw();
};
app.onhostcontextchanged = (ctx) => {
  applyHost(ctx);
  draw();
};

await app.connect();
installFullscreen(app);
applyHost(app.getHostContext());
draw();
