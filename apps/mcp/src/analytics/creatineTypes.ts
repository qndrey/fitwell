// Creatine on one day, for the food card and the Today view. Types and words only: the browser bundles import this file.

export interface CreatineDay {
  /** The day it is about; what is logged in a view goes to this day. */
  day: string;
  /** The person's usual daily amount in grams. Without one nothing about creatine is shown. */
  goalG: number;
  takenG: number;
  /** Said until it is logged, and only for today: with every food log, a little firmer in the evening. */
  reminder?: string;
  evening?: boolean;
}

/** From 18:00 on the person's own clock the day is nearly over, so the reminder says so. */
export const EVENING_MINUTE = 18 * 60;
/** The most a day can hold: above the 20 to 25 g a day of a loading phase, and low enough to catch 50 typed for 5. */
export const CREATINE_MAX_G = 30;
export const CREATINE_TOO_MUCH = `That would be more than ${CREATINE_MAX_G} g of creatine on one day. Check the amount.`;

/** One scoop: what the amount field starts with. */
const SCOOP_G = 5;
/** The likely next dose: a scoop, or what is left when that is less. 10 g a day is then two taps of 5 g; any other amount is typed. */
export const doseLeft = (c: CreatineDay) => Math.min(SCOOP_G, Math.max(0, c.goalG - c.takenG));

export const grams = (n: number) => `${Math.round(n * 10) / 10} g`;
