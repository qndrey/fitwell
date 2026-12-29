// The moments: the clumsy paper person, shown only when nothing is waiting for a tap (empty, loading, could not open, finished, a milestone).
// No jokes near allergies, injuries, weight or calories.
import { h, type Child } from './dom';
import { picture } from './picture';
import { rope, trip, type Picture } from './pictures';

/** A picture with a line in big letters and what goes under it. */
export function moment(p: Picture, says: string | null, ...rest: Child[]): HTMLElement {
  return h('figure', { className: 'moment' }, picture(p), h('figcaption', {}, says && h('p', { className: 'says' }, says), ...rest));
}

/** Something went wrong: first what happened and what to do, then who it was. `joke: false` where a joke has no place. */
export function tripped(text: string, detail?: string, joke = true): HTMLElement {
  return h('div', { className: 'center' }, moment(trip, null, h('p', { className: 'error' }, text), joke && h('p', { className: 'muted small' }, 'I tripped over something.'), detail && h('p', { className: 'muted small' }, detail)));
}

/** Nothing here yet: the error if there is one, else the loading line. The picture comes only when it takes longer than a second. */
export function waiting(error: string, loading: string): HTMLElement {
  if (error) return tripped(error);
  return h('div', { className: 'center' }, h('figure', { className: 'moment late' }, picture(rope), h('figcaption', {}, h('p', { className: 'muted' }, loading))));
}
