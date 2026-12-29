import { h } from './dom';


/** The class of the tape for the nth sheet (from 0) of a list: the first and every third one, by turns at the left and the right. See paper.css. */
export const taped = (n: number): string => (n % 3 !== 0 ? '' : n % 6 === 0 ? ' taped' : ' taped right');

/** Set marks ("●●○", "✓", "–") as bits of paper: filled is done, a dash is skipped, empty is still to do. The characters stay in the text. */
export const bits = (marks: string): HTMLElement[] => [...marks].map((c) => h('i', { className: `bit ${c === '●' || c === '✓' ? 'on' : c === '–' ? 'skip' : 'open'}` }, c));
