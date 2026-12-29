// The sticker album: the firsts and highs of everything the person ever lifted, and their milestones. `buildAlbum` is pure.
import type { Achievement, AchievementKind, AchievementsData } from '../data/achievements';
import type { StoredExercise } from '../data/workoutData';
import { TOTAL_MARKS, WORKOUT_MARKS, type Album } from './albumTypes';
import { achievementsOf, loadStreaks, type StreakDeps } from './streaks';

const ORDER: AchievementKind[] = ['training_weeks', 'logging_weeks', 'logging_days', 'protein_days', 'goal_weight'];

/** `workouts` oldest first. */
export function buildAlbum(workouts: { day: string; exercises: StoredExercise[] }[], reached: Pick<Achievement, 'kind' | 'threshold' | 'achievedAt'>[]): Album {
  const album: Album = { setHighs: [], workoutHighs: [], totalKg: 0, totalMarks: [], workouts: 0, workoutMarks: [], milestones: [] };
  let best = 0;
  let most = 0;
  for (const w of workouts) {
    let volume = 0;
    let heaviest = 0;
    for (const e of w.exercises) {
      if (e.load === 'bodyweight' || e.mode === 'time') continue;
      for (const s of e.sets) {
        if (s.type !== 'working' || s.done === false || s.skipped || !s.weightKg || !s.reps) continue;
        volume += s.weightKg * s.reps;
        heaviest = Math.max(heaviest, s.weightKg);
      }
    }
    if (heaviest > best) album.setHighs.push({ day: w.day, kg: (best = heaviest) });
    if (volume > most) album.workoutHighs.push({ day: w.day, kg: Math.round((most = volume)) });
    const before = album.totalKg;
    album.totalKg += volume;
    for (const kg of TOTAL_MARKS) if (before < kg && album.totalKg >= kg) album.totalMarks.push({ day: w.day, kg });
    album.workouts += 1;
    if ((WORKOUT_MARKS as readonly number[]).includes(album.workouts)) album.workoutMarks.push({ day: w.day, count: album.workouts });
  }
  album.totalKg = Math.round(album.totalKg);
  for (const kind of ORDER) {
    // The highest one, on the first day it was reached.
    const top = reached.filter((a) => a.kind === kind).sort((a, b) => b.threshold - a.threshold || a.achievedAt.localeCompare(b.achievedAt))[0];
    if (top) album.milestones.push({ kind, threshold: top.threshold, day: top.achievedAt });
  }
  return album;
}

/** Reads only: a milestone that is news stays news for the milestone page. */
export async function loadAlbum(deps: StreakDeps & { achievements: AchievementsData }): Promise<Album> {
  const [workouts, stored, streaks] = await Promise.all([deps.workouts.lifted(), deps.achievements.list(), loadStreaks(deps)]);
  return buildAlbum(workouts, [...stored, ...achievementsOf(streaks.result)]);
}
