// What the picture of a new best says, without any drawing: one place decides it, so the preview, the saved picture and the text alternative cannot differ.
import { liftedText, type Lifted } from './liftedAs';

export interface RecordCard {
  weightKg: number;
  like: Lifted;
  exercise: string;
  reps: number;
}
export interface RecordCardOptions {
  theme: 'light' | 'dark';
  showExercise: boolean;
  showBrand: boolean;
}
export const recordDefaults = (): RecordCardOptions => ({ theme: 'light', showExercise: true, showBrand: true });

const kg = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ''));

export function recordCardText(c: RecordCard, o: RecordCardOptions) {
  const foot = [o.showExercise && `${c.exercise}, ${c.reps} ${c.reps === 1 ? 'rep' : 'reps'}`, o.showBrand && 'Fitwell'].filter((s): s is string => Boolean(s)).join(' · ');
  return { label: 'New best', big: `${kg(c.weightKg)} kg`, says: `That’s about ${liftedText(c.like)}.`, foot: foot || null };
}

export const describeRecord = (t: ReturnType<typeof recordCardText>) => `${t.label}: ${t.big}. ${t.says}${t.foot ? ` ${t.foot}.` : ''}`;
