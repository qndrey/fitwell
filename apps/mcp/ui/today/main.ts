import { App, applyDocumentTheme, applyHostFonts, applyHostStyleVariables, type McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { APP_CAPABILITIES, installFullscreen } from '../shared/fullscreen';
import type { TodayMeal, TodayQuickAdd, TodayView } from '../../src/analytics/todayTypes';
import { fmtDay } from '../shared/chart';
import { creatineRow } from '../shared/creatine';
import { h } from '../shared/dom';
import { textButton } from '../shared/icons';
import { tripped, waiting } from '../shared/moment';
import { hasChat } from '../shared/chat';
import { scanCard } from './scan';

const state = { today: null as TodayView | null, error: '', busy: new Set<string>() };

const root = document.getElementById('app')!;
const app = new App({ name: 'Fitwell today', version: '0.1.0' }, APP_CAPABILITIES, { autoResize: true });

const scan = scanCard(app, (data) => {
  const today = data.today as TodayView | undefined;
  if (today) state.today = today;
  render();
});

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Calls an app tool, takes the fresh day from its answer and redraws; a refusal is shown, not hidden. */
async function act(key: string, name: string, args: Record<string, unknown>) {
  if (state.busy.has(key)) return;
  state.busy.add(key);
  state.error = '';
  render();
  try {
    const res = await app.callServerTool({ name, arguments: args });
    const today = (res.structuredContent as { today?: TodayView } | undefined)?.today;
    if (res.isError || !today) throw new Error((res.content as { text?: string }[] | undefined)?.[0]?.text ?? 'refused');
    state.today = today;
  } catch (e) {
    state.error = e instanceof Error && e.message !== 'refused' ? e.message : 'That did not go through. Try again.';
  }
  state.busy.delete(key);
  render();
}

function left(t: TodayView) {
  const { kcal } = t.remaining;
  const goal = t.goals.kcal;
  const pct = goal ? Math.min(100, Math.round((t.eaten.kcal / goal) * 100)) : 0;
  return h(
    'section',
    { className: 'card', 'aria-label': 'Left today' },
    h('h2', {}, 'Left today'),
    kcal === null
      ? h('p', { className: 'muted' }, `${plural(t.eaten.kcal, 'kcal')} eaten so far. Ask your agent to set calorie goals and the rest shows here.`)
      : h('p', { className: 'headline' }, kcal >= 0 ? `${kcal.toLocaleString('en-US')} kcal ` : `${(-kcal).toLocaleString('en-US')} kcal over `, h('small', {}, kcal >= 0 ? `left of ${goal!.toLocaleString('en-US')}` : `of ${goal!.toLocaleString('en-US')}`)),
    goal ? h('div', { className: 'bar', role: 'img', 'aria-label': `${pct} % of the calorie goal eaten` }, h('i', { className: kcal! < 0 ? 'over' : '', css: { width: `${pct}%` } })) : null,
    h(
      'p',
      { className: 'muted small' },
      t.remaining.protein === null ? `${t.eaten.protein} g protein` : t.remaining.protein >= 0 ? `${t.remaining.protein} g protein to go` : `${-t.remaining.protein} g protein over the goal`,
      ` · eaten: ${Math.round(t.eaten.carbs)} g carbs, ${Math.round(t.eaten.fat)} g fat`,
    ),
  );
}

function meal(m: TodayMeal) {
  const key = `plan:${m.slot}`;
  return h(
    'li',
    { className: 'row' },
    h('div', { className: 'grow' }, h('span', { className: 'who' }, cap(m.slot)), h('span', { className: 'meta' }, `${m.items.map((i) => i.name).join(', ')} · ${m.kcal} kcal`)),
    m.allLogged
      ? h('span', { className: 'stamp' }, '✓ Logged')
      : textButton(null, 'Ate it', () => void act(key, 'today_eat_planned', { slot: m.slot }), { className: 'action', disabled: state.busy.has(key), label: `Log ${m.slot} as eaten` }),
  );
}

function again(q: TodayQuickAdd) {
  const key = `qa:${q.entryId}`;
  return h(
    'li',
    { className: 'row' },
    h('div', { className: 'grow' }, h('span', { className: 'who' }, q.name), h('span', { className: 'meta' }, `${q.estimated ? '~' : ''}${q.grams} g · ${q.kcalRange ? `${q.kcal} kcal (${q.kcalRange.low} to ${q.kcalRange.high})` : `${q.kcal} kcal`} · ${q.protein} g protein`)),
    textButton(null, 'Add', () => void act(key, 'today_quick_add', { entry_id: q.entryId }), { className: 'action', disabled: state.busy.has(key), label: `Log ${q.name} again` }),
  );
}

function draw() {
  const t = state.today;
  if (!t) {
    root.replaceChildren(waiting(state.error, 'Loading today…'));
    return;
  }
  const done = t.training.doneToday;
  const parts: (Node | null)[] = [
    h('header', {}, h('h1', {}, 'Today'), h('span', { className: 'muted small' }, `${fmtDay(t.day, false)} · adding to ${t.slot}`)),
    state.error ? h('p', { className: 'error', role: 'alert' }, state.error) : null,
    left(t),
    t.creatine ? h('section', { className: 'card', 'aria-label': 'Creatine today' }, creatineRow(t.creatine, state.busy.has('creatine'), (grams) => void act('creatine', 'today_log_creatine', { grams }))) : null,
    t.planned.length > 0 ? h('section', { className: 'card', 'aria-label': 'Planned meals' }, h('h2', {}, 'Planned'), h('ul', { className: 'rows' }, ...t.planned.map(meal))) : null,
    scan.element,
    t.quickAdd.length > 0
      ? h('section', { className: 'card', 'aria-label': 'Log again' }, h('h2', {}, 'Log again'), h('p', { className: 'muted small' }, 'Foods you eat often, with the amount you had last time.'), h('ul', { className: 'rows' }, ...t.quickAdd.map(again)))
      : null,
    h(
      'section',
      { className: 'card', 'aria-label': 'Water and steps' },
      h('h2', {}, 'Water and steps'),
      h('p', { className: 'headline' }, `${t.waterMl.toLocaleString('en-US')} ml `, h('small', {}, t.waterGoalMl ? `of ${t.waterGoalMl.toLocaleString('en-US')} water` : 'water'), t.steps !== null ? h('span', {}, `  ${t.steps.toLocaleString('en-US')} `) : null, t.steps !== null ? h('small', {}, 'steps') : null),
      t.waterGoalMl ? h('div', { className: 'bar', role: 'img', 'aria-label': `${Math.min(100, Math.round((t.waterMl / t.waterGoalMl) * 100))} % of the water goal` }, h('i', { css: { width: `${Math.min(100, Math.round((t.waterMl / t.waterGoalMl) * 100))}%` } })) : null,
      h('div', { className: 'choices' }, ...[250, 500].map((ml) => textButton(null, `+${ml} ml`, () => void act(`water:${ml}`, 'today_add_water', { ml }), { className: 'action', disabled: state.busy.has(`water:${ml}`), label: `Add ${ml} millilitres of water` }))),
    ),
    h(
      'section',
      { className: 'card', 'aria-label': 'Training' },
      h('h2', {}, 'Training'),
      done.length > 0 ? h('ul', { className: 'rows' }, ...done.map((w) => h('li', { className: 'row' }, h('div', { className: 'grow' }, h('span', { className: 'who' }, w.name), h('span', { className: 'meta' }, `${cap(w.type)}${w.minutes ? ` · ${w.minutes} min` : ''}`))))) : h('p', { className: 'muted' }, 'Nothing logged today yet.'),
      (t.training.assigned ?? []).length > 0
        ? h(
            'ul',
            { className: 'rows', 'aria-label': 'From your coach' },
            ...t.training.assigned!.map((a) =>
              h(
                'li',
                { className: 'row' },
                h(
                  'div',
                  { className: 'grow' },
                  h('span', { className: 'who' }, a.name),
                  h('span', { className: 'meta' }, `From ${a.from} · ${a.summary}${a.dueOn ? (a.dueOn < t.day ? ` · was due ${fmtDay(a.dueOn, false)}` : ' · today') : ''}${a.started ? ' · started' : ''}`),
                  // The coach's note is another person's text: drawn as text, never as markup.
                  a.note ? h('span', { className: 'meta' }, `“${a.note}”`) : null,
                ),
                hasChat(app) && textButton(null, a.started ? 'Ask your agent to open it' : 'Ask your agent to start it', () => void app.sendMessage({ role: 'user', content: [{ type: 'text', text: `Start the workout my coach assigned: call start_workout with assignment_id ${a.assignmentId}.` }] }).catch(() => undefined), { className: 'action', label: `Ask your agent to start ${a.name}` }),
              ),
            ),
          )
        : null,
      t.training.suggested
        ? h(
            'p',
            { className: 'muted small' },
            `Suggested: ${t.training.suggested.name}, `,
            t.training.suggested.daysSince === null ? 'not done yet' : `${plural(t.training.suggested.daysSince, 'day')} since you did it`,
            '. ',
            hasChat(app) && textButton(null, 'Ask your agent to start it', () => void app.sendMessage({ role: 'user', content: [{ type: 'text', text: `Start my ${t.training.suggested!.name} workout: call start_workout with template_id ${t.training.suggested!.templateId}.` }] }).catch(() => undefined), { className: 'action', label: `Ask your agent to start ${t.training.suggested.name}` }),
          )
        : null,
    ),
  ];
  root.replaceChildren(...parts.filter((x): x is Node => x !== null));
}

function render() {
  try {
    draw();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    root.replaceChildren(tripped('Today could not be drawn.', message));
    void app.sendLog({ level: 'error', data: `today draw failed: ${message}` }).catch(() => undefined);
  }
}

function applyHost(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
  if (ctx.styles?.css?.fonts) applyHostFonts(ctx.styles.css.fonts);
}

app.ontoolresult = (result) => {
  const today = (result.structuredContent as { today?: TodayView } | undefined)?.today;
  if (today) {
    state.today = today;
    render();
  } else if (result.isError) {
    state.error = 'Today could not be opened. Your agent will explain why.';
    render();
  }
};
app.onteardown = () => {
  scan.stop();
  return {};
};
app.onhostcontextchanged = (ctx) => {
  applyHost(ctx);
  render();
};

await app.connect();
installFullscreen(app);
applyHost(app.getHostContext());
render();
