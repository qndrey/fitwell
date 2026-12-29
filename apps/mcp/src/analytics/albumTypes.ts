// What the sticker album of the dashboard is drawn from. Plain data: which thing weighs how much is the view's (ui/shared/liftedAs.ts).
import type { AchievementKind } from './celebrationTypes';

export interface Reached {
  day: string;
  kg: number;
}

export interface Album {
  /** Every time the heaviest weight in one set went up, oldest first. Never a bodyweight or timed exercise: that number would be the person's own weight. */
  setHighs: Reached[];
  /** Every time the most lifted in one workout went up, oldest first. */
  workoutHighs: Reached[];
  /** Everything ever lifted, and the day it passed each of TOTAL_MARKS. */
  totalKg: number;
  totalMarks: Reached[];
  /** Finished strength workouts, and the day of each of WORKOUT_MARKS. */
  workouts: number;
  workoutMarks: { day: string; count: number }[];
  /** The highest milestone of each kind, in a fixed order. */
  milestones: { kind: AchievementKind; threshold: number; day: string }[];
}

/** Half a plane, a plane, half a rocket, a rocket, and the round tonnes. */
export const TOTAL_MARKS = [10_000, 20_500, 41_000, 100_000, 275_000, 550_000, 1_000_000] as const;
export const WORKOUT_MARKS = [10, 50, 100, 250, 500, 1000] as const;
