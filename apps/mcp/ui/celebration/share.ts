// The "Make a card" panel of the milestone view (F4): choices, a live preview, and saving or copying the picture.
// The canvas is the preview and the saved image at once, and its text alternative lists exactly the words on it.
import type { App } from '@modelcontextprotocol/ext-apps';
import type { Celebration } from '../../src/analytics/celebrationTypes';
import { cardActions, check, choice } from '../shared/cardMaker';
import { h } from '../shared/dom';
import { tape } from '../shared/pictures';
import { decode, largeArt, type Art } from '../shared/shareArt';
import { drawCard } from '../shared/shareCard';
import { defaultOptions, describeCard, FORMATS, type CardFormat, type CardOptions } from '../shared/shareCardText';

export function sharePanel(c: Celebration, app: App): HTMLElement {
  const o: CardOptions = defaultOptions(c);
  const canvas = h('canvas', { className: 'card-canvas' });
  const actions = cardActions(app, canvas, `fitwell-${c.kind}-${c.threshold}.png`);
  const pictures: { person: Art | null; light: Art | null; dark: Art | null } = { person: null, light: null, dark: null };

  const redraw = () => {
    const content = drawCard(canvas, c, o, { gym: pictures[o.theme], person: pictures.person });
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', `Card preview: ${describeCard(content)}`);
    actions.changed();
  };
  const nameInput = h('input', { type: 'text', maxLength: 40, placeholder: 'Your name', className: 'name-input', 'aria-label': 'Name on the card', hidden: true, oninput: (e: Event) => { o.name = (e.target as HTMLInputElement).value; redraw(); } });

  // The card shows at once and gets its gym and a sharp person as the large pictures come.
  const fetchGym = () => {
    const theme = o.theme;
    if (!pictures[theme]) void largeArt(app, `gym-${theme}`).then((art) => art && ((pictures[theme] = art), redraw()));
  };
  if (c.kind !== 'goal_weight') {
    void decode(tape.src).then((art) => !pictures.person && ((pictures.person = art), redraw()));
    void largeArt(app, 'tape').then((art) => art && ((pictures.person = art), redraw()));
  }
  fetchGym();

  /** Sets a choice and draws the card again. */
  const on = <T,>(set: (v: T) => void) => (v: T) => { set(v); redraw(); };
  const panel = h(
    'div',
    { className: 'share' },
    h('h2', {}, 'Make a card'),
    choice<CardFormat>('Format', (Object.keys(FORMATS) as CardFormat[]).map((k) => [k, FORMATS[k].label] as const), () => o.format, on((v) => { o.format = v; })),
    choice<CardOptions['theme']>('Theme', [['light', 'Light'], ['dark', 'Dark']], () => o.theme, on((v) => { o.theme = v; fetchGym(); })),
    h(
      'div',
      { className: 'checks' },
      ...c.took.map((t, i) => check(`${t.label}`, () => o.numbers[i]!, on((v) => { o.numbers[i] = v; }))),
      check('Date', () => o.showDate, on((v) => { o.showDate = v; })),
      ...(c.kind === 'goal_weight' && c.goalKg !== null ? [check('Goal weight', () => o.showGoalWeight, on((v) => { o.showGoalWeight = v; }))] : []),
      check('My name', () => o.showName, on((v) => { o.showName = v; nameInput.hidden = !v; if (v) nameInput.focus(); })),
      check('Fitwell', () => o.showBrand, on((v) => { o.showBrand = v; })),
    ),
    nameInput,
    canvas,
    actions.element,
    h('p', { className: 'muted small' }, 'The picture is made here, on your device. Fitwell does not keep or post it. Your name and weight are on it only when you turn them on.'),
  );
  redraw();
  return panel;
}
