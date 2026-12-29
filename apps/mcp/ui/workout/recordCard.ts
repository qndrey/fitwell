// "Share it": the new best as a picture for a Story, with the paper person and what it weighs about as much as. Drawn here; nothing is sent or kept.
import type { App } from '@modelcontextprotocol/ext-apps';
import { cardActions, check, choice } from '../shared/cardMaker';
import { h } from '../shared/dom';
import { drawCutout, drawGym, drawHalf, drawStrip } from '../shared/paperCard';
import { hold } from '../shared/pictures';
import { describeRecord, recordCardText, recordDefaults, type RecordCard, type RecordCardOptions } from '../shared/recordCardText';
import { decode, largeArt, type Art } from '../shared/shareArt';
import { LOADS } from './loads';

interface Pictures {
  gym: Art | null;
  person: Art | null;
  load: Art | null;
}

function draw(canvas: HTMLCanvasElement, c: RecordCard, o: RecordCardOptions, p: Pictures) {
  canvas.width = 1080;
  canvas.height = 1920;
  const ctx = canvas.getContext('2d')!;
  const text = recordCardText(c, o);
  drawGym(ctx, o.theme, p.gym);

  // The words and the figure keep clear of the bars the apps draw over the top and the bottom of a Story.
  let y = 255;
  y += drawStrip(ctx, o.theme, text.label, 70, y, { size: 58, hot: true, tilt: -2 }) + 14;
  y += drawStrip(ctx, o.theme, text.big, 70, y, { size: 180, weight: 850, tilt: 0.8 }) + 16;
  drawStrip(ctx, o.theme, text.says, 70, y, { size: 56, tilt: -0.6, max: 940 });

  const ground = 1570;
  const tall = 640;
  const middle = 600;
  if (p.person) drawCutout(ctx, o.theme, p.person, middle, ground, tall);
  if (p.load) {
    const shown = c.like.count <= 3 ? c.like.count : 1;
    const each = tall * (shown > 1 ? 0.31 : 0.42);
    const wide = (p.load.width / p.load.height) * each * 0.94;
    const board = ground - tall + 22; // the load stands on the board, over its top edge
    for (let i = 0; i < shown; i++) (c.like.half ? drawHalf : drawCutout)(ctx, o.theme, p.load, middle + (i - (shown - 1) / 2) * wide, board, each);
    if (shown < c.like.count) drawStrip(ctx, o.theme, `× ${c.like.count}`, middle + wide / 2 + 20, board - each * 0.75, { size: 60, hot: true, tilt: 3 });
  }
  if (text.foot) drawStrip(ctx, o.theme, text.foot, 540, 1606, { size: 38, weight: 700, tilt: -0.5, max: 940, align: 'center' });
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `Picture preview: ${describeRecord(text)}`);
}

export function recordCardPanel(app: App, c: RecordCard): HTMLElement {
  const o = recordDefaults();
  const canvas = h('canvas', { className: 'card-canvas' });
  const actions = cardActions(app, canvas, 'fitwell-new-best.png');
  const small: Omit<Pictures, 'gym'> = { person: null, load: null };
  const large: { person: Art | null; load: Art | null; light: Art | null; dark: Art | null } = { person: null, load: null, light: null, dark: null };

  const redraw = () => {
    draw(canvas, c, o, { gym: large[o.theme], person: large.person ?? small.person, load: large.load ?? small.load });
    actions.changed();
  };
  /** The card shows at once with the small pictures and gets sharp as the large ones come. */
  const fetchGym = () => {
    const theme = o.theme;
    if (!large[theme]) void largeArt(app, `gym-${theme}`).then((art) => art && ((large[theme] = art), redraw()));
  };
  void Promise.all([decode(hold.src), decode(LOADS[c.like.thing.key]!.src)]).then(([person, load]) => ((small.person = person), (small.load = load), redraw()));
  void largeArt(app, 'hold').then((art) => art && ((large.person = art), redraw()));
  void largeArt(app, `o-${c.like.thing.key}`).then((art) => art && ((large.load = art), redraw()));
  fetchGym();
  redraw();

  return h(
    'div',
    { className: 'share', role: 'group', 'aria-label': 'Share the new best' },
    choice('Theme', [['light', 'Day'], ['dark', 'Night']] as const, () => o.theme, (v) => ((o.theme = v), fetchGym(), redraw())),
    h('div', { className: 'checks' }, check('Exercise', () => o.showExercise, (v) => ((o.showExercise = v), redraw())), check('Fitwell', () => o.showBrand, (v) => ((o.showBrand = v), redraw()))),
    canvas,
    actions.element,
    h('p', { className: 'muted small' }, 'The picture is made here, on your device. Fitwell does not keep or post it.'),
  );
}
