// Creatine with how much was taken and one button, in the food card and in Today. Drawn only for someone who tracks it.
import { CREATINE_MAX_G, doseLeft, grams, type CreatineDay } from '../../src/analytics/creatineTypes';
import { h } from './dom';
import { textButton } from './icons';

const words = (c: CreatineDay) => {
  if (c.takenG >= c.goalG) return grams(c.takenG);
  if (c.takenG > 0) return `${grams(c.takenG)} of ${grams(c.goalG)} so far`;
  if (c.reminder === undefined) return 'Not logged for this day';
  return c.evening ? "Not logged yet, and it's evening" : 'Not logged yet today';
};

/** What is typed but not logged yet: the view is drawn again while someone types (a theme change, a failed tap), and it must not be lost. */
let draft: { day: string; takenG: number; value: string } | null = null;

export function creatineRow(c: CreatineDay, busy: boolean, onLog: (g: number) => void) {
  const done = c.takenG >= c.goalG;
  const usual = Math.round(doseLeft(c) * 10) / 10;
  const kept = draft && draft.day === c.day && draft.takenG === c.takenG ? draft.value : String(usual);
  const amount = h('input', { type: 'number', inputMode: 'decimal', min: '0.5', max: String(CREATINE_MAX_G), step: '0.5', value: kept, disabled: busy, 'aria-label': 'Grams of creatine taken' }) as HTMLInputElement;
  const log = () => {
    const g = Number(amount.value.replace(',', '.'));
    if (g > 0 && g <= CREATINE_MAX_G) onLog(g);
    else amount.focus();
  };
  amount.addEventListener('input', () => { draft = { day: c.day, takenG: c.takenG, value: amount.value }; });
  amount.addEventListener('keydown', (e) => { if (e.key === 'Enter') log(); });
  return h(
    'div',
    { className: `creatine${c.reminder !== undefined && !done ? ' open' : ''}`, role: 'group', 'aria-label': 'Creatine' },
    h('div', { className: 'grow' }, h('span', { className: 'who' }, 'Creatine'), h('span', { className: 'meta' }, words(c))),
    done ? h('span', { className: 'stamp' }, '✓ Taken') : h('div', { className: 'dose' }, amount, h('span', { className: 'unit' }, 'g'), textButton(null, 'Took it', log, { className: 'action', disabled: busy, label: 'Log this creatine' })),
  );
}
