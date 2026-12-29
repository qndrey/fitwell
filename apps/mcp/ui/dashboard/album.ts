// The Album card of the dashboard: a sticker for every thing the person has lifted, in one set, in one workout and all together, and their milestones and firsts.
import { TOTAL_MARKS, WORKOUT_MARKS, type Album, type Reached } from '../../src/analytics/albumTypes';
import type { AchievementKind } from '../../src/analytics/celebrationTypes';
import { empty, heading, tint } from '../shared/blocks';
import { fmtDay } from '../shared/chart';
import { h, type Child } from '../shared/dom';
import { halfText, PLANET, THINGS, type Thing } from '../shared/liftedAs';
import { moment } from '../shared/moment';
import { halfPicture, picture } from '../shared/picture';
import { WITH_PLANET } from './scenes';
import { STICKERS } from './stickers';

const kg = (n: number) => `${n.toLocaleString('en-US')} kg`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const firstDay = (highs: Reached[], need: number) => highs.find((x) => x.kg >= need)?.day;
const between = (from: number, to: number) => THINGS.filter((t) => t.kg >= from && t.kg <= to);

/** Which things belong to which shelf. A motorbike in one set is for very few; in one workout nearly everybody gets it. */
export const SHELVES = { set: between(0, 100), workout: between(101, 7000), total: [...between(7001, Number.POSITIVE_INFINITY), PLANET] };

interface Sticker {
  thing: Thing;
  /** The day it was collected; undefined while it is not. */
  day: string | undefined;
  /** Half of its weight is reached, but not all of it. */
  half: boolean;
}
const onShelf = (things: readonly Thing[], highs: Reached[]): Sticker[] => things.map((thing) => {
  const day = firstDay(highs, thing.kg);
  return { thing, day, half: !day && firstDay(highs, thing.kg / 2) !== undefined };
});

export function stickersOf(a: Album) {
  const set = onShelf(SHELVES.set, a.setHighs);
  const workout = onShelf(SHELVES.workout, a.workoutHighs);
  const total = onShelf(SHELVES.total, a.totalMarks);
  const all = [...set, ...workout, ...total];
  return { set, workout, total, have: all.filter((s) => s.day).length, halves: all.filter((s) => s.half).length, of: all.length };
}

/** One shelf. Half of a thing is coloured halfway up. The next thing to get shows its outline and its name, the ones after it only an outline. */
function shelf(title: string, stickers: Sticker[], years: boolean): Child {
  const next = stickers.find((s) => !s.day && !s.half);
  return h(
    'section',
    { className: 'tint shelf' },
    h('h3', {}, title),
    h(
      'ul',
      { className: 'stickers' },
      ...stickers.map((s) => {
        const known = Boolean(s.day) || s.half || s === next;
        const planet = s.thing === PLANET;
        return h(
          'li',
          { className: s.day ? '' : s.half ? 'halfway' : 'todo' },
          h('span', { className: 'thing' }, s.half ? halfPicture(STICKERS[s.thing.key]) : picture(STICKERS[s.thing.key], s.day ? '' : 'outline')),
          h('strong', {}, s.half ? cap(halfText(s.thing)) : known || planet ? cap(s.thing.one) : h('span', { 'aria-hidden': 'true' }, '?'), !s.day && !s.half && h('span', { className: 'sr-only' }, known || planet ? ', not collected yet' : 'Not collected yet')),
          h('span', { className: 'muted small' }, planet ? '0 % done. Keep going.' : s.day ? fmtDay(s.day, years) : s.half ? `full: ${kg(s.thing.kg)}` : known ? kg(s.thing.kg) : null),
        );
      }),
    ),
  );
}

const plural = (n: number, one: string) => (n === 1 ? one : `${one}s`);
const MILESTONE: Record<AchievementKind, (n: number) => [string, string]> = {
  training_weeks: (n) => [String(n), `${plural(n, 'week')} of training`],
  logging_weeks: (n) => [String(n), `${plural(n, 'week')} of logging`],
  logging_days: (n) => [String(n), `${plural(n, 'day')} of logging in a row`],
  protein_days: (n) => [String(n), `${plural(n, 'day')} at your protein goal`],
  goal_weight: () => ['✓', 'Goal weight reached'],
};
const TONNES = TOTAL_MARKS.filter((x) => x % 10_000 === 0 && String(x).startsWith('1'));
const tonnes = (x: number) => `${(x / 1000).toLocaleString('en-US')} t`;

interface Badge {
  big: string;
  text: string;
  day?: string;
}

/** The milestones reached, the lifetime firsts reached, and the next one of each kind of first. */
export function badgesOf(a: Album): Badge[] {
  const reached = (marks: readonly number[], day: (m: number) => string | undefined, badge: (m: number) => Omit<Badge, 'day'>): Badge[] => {
    const upTo = marks.findIndex((m) => !day(m));
    return marks.slice(0, upTo < 0 ? marks.length : upTo + 1).map((m) => ({ ...badge(m), day: day(m) }));
  };
  const all = [
    ...a.milestones.map((m): Badge => { const [big, text] = MILESTONE[m.kind](m.threshold); return { big, text, day: m.day }; }),
    ...reached(WORKOUT_MARKS, (m) => a.workoutMarks.find((x) => x.count === m)?.day, (m) => ({ big: m.toLocaleString('en-US'), text: 'workouts' })),
    ...reached([100], (m) => firstDay(a.setHighs, m), (m) => ({ big: kg(m).replace(' ', ' '), text: 'in one set' })),
    ...reached(TONNES, (m) => a.totalMarks.find((x) => x.kg === m)?.day, (m) => ({ big: tonnes(m), text: 'lifted in total' })),
  ];
  return [...all.filter((b) => b.day), ...all.filter((b) => !b.day)];
}

export function albumCard(a: Album): { key: 'album'; name: string; say?: string; body: Child[] } {
  const name = 'Album';
  const s = stickersOf(a);
  const badges = badgesOf(a);
  if (a.workouts === 0 && a.milestones.length === 0) return { key: 'album', name, body: [heading(name), moment(WITH_PLANET, 'The plan. Start with a cat.', h('p', { className: 'muted' }, 'Finish a workout with weights to get your first sticker.'))] };
  // Days carry the year when the album spans more than one.
  const days = [...s.set, ...s.workout, ...s.total, ...badges].flatMap((x) => (x.day ? [x.day.slice(0, 4)] : []));
  const years = new Set(days).size > 1;
  const count = `${s.have} of ${s.of}`;
  return {
    key: 'album',
    name,
    say: `${count} things lifted`,
    body: [
      heading(name),
      tint(count, s.halves ? `things lifted, and ${s.halves === 1 ? 'half of another' : `half of ${s.halves} more`}` : 'things lifted'),
      shelf('In one set', s.set, years),
      shelf('In one workout', s.workout, years),
      shelf('All together', s.total, years),
      h(
        'section',
        { className: 'tint shelf' },
        h('h3', {}, 'Milestones and firsts'),
        h('ul', { className: 'stickers' }, ...badges.map((b) => h('li', { className: b.day ? '' : 'todo' }, h('span', { className: `badge${b.big.length > 3 ? ' long' : ''}` }, b.big), h('strong', {}, b.text, !b.day && h('span', { className: 'sr-only' }, ', not reached yet')), h('span', { className: 'muted small' }, b.day ? fmtDay(b.day, years) : 'next')))),
      ),
      empty('Weights are typical ones. No hippo was harmed. Bodyweight exercises do not count here.'),
    ],
  };
}
