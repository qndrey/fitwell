// What the week view draws: one week's training, planned meals and shopping list. Pure types, shared with the view.
import type { ShoppingData } from '../planning/shoppingTypes';
import type { MealPlanView } from './mealPlanTypes';

export interface WeekSession {
  /** "Day A". */
  label: string;
  name: string;
  status: 'done' | 'next' | 'later';
  /** "Barbell Squat 3×5". */
  exercises: string[];
}

export interface WeekData {
  weekStart: string;
  today: string;
  /** The two weeks the view can switch between: this one and the next. */
  weeks: [string, string];
  training: {
    /** The active program's current week of sessions (a program is a sequence of sessions, not fixed weekdays). Null without one. */
    program: { name: string; week: number; weeks: number; deload: boolean; finished: boolean; sessions: WeekSession[] } | null;
    /** Saved workouts, shown when there is no program. */
    saved: { name: string; exercises: string[] }[];
    /** What was trained in this calendar week, oldest first. */
    done: { day: string; weekday: string; name: string; minutes: number | null }[];
  };
  meals: MealPlanView | null;
  /** Recipes planned more than once, to cook in one go. */
  batch: { recipe: string; servings: number; meals: string[] }[];
  shopping: ShoppingData | null;
}
