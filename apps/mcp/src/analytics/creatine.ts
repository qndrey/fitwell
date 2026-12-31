// Creatine for one day against the usual amount. Pure: no I/O.
import { EVENING_MINUTE, grams, type CreatineDay } from './creatineTypes';

export function creatineDay(i: { day: string; today: string; minute: number; goalG: number | null | undefined; takenG: number | undefined }): CreatineDay | undefined {
  if (!i.goalG) return undefined;
  const takenG = i.takenG ?? 0;
  const base = { day: i.day, goalG: i.goalG, takenG };
  if (i.day !== i.today || takenG >= i.goalG) return base;
  const evening = i.minute >= EVENING_MINUTE;
  const amount = takenG > 0 ? `${grams(takenG)} of ${grams(i.goalG)} creatine logged today` : `Creatine (${grams(i.goalG)}) is not logged yet today`;
  return { ...base, reminder: evening ? `${amount}, and it is evening.` : `${amount}.`, ...(evening ? { evening } : {}) };
}
