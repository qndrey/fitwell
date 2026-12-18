// Splits the test files over CI runners (`vitest run --shard=i/n`) by how long they take instead of by count. Vitest's own split
// orders the files by a hash of their path and cuts the list into equal counts, so one runner can get several of the browser files
// that take two to three minutes each while another gets only quick ones.
import { relative } from 'node:path';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/** Seconds per file, measured on 2026-12-18 with 3 workers (a JSON report of one full run). A file not listed counts as DEFAULT; refresh when a file grows a lot. */
const SECONDS: Record<string, number> = {
  'tests/workout-cards-logging.test.ts': 287,
  'tests/workout-cards-moves.test.ts': 237,
  'tests/workout-cards-secondary.test.ts': 211,
  'tests/workout-cards-dock.test.ts': 178,
  'tests/workout-cards-finish.test.ts': 168,
  'tests/review-cards.test.ts': 142,
  'tests/dashboard-cards.test.ts': 137,
  'tests/muscles-compare.test.ts': 136,
  'tests/workout-cards-pager.test.ts': 122,
  'tests/workout-report-muscles.test.ts': 61,
  'tests/workout-fullscreen.test.ts': 53,
  'tests/workout-cards-record-cue.test.ts': 42,
  'tests/workout-cards-effort.test.ts': 40,
  'tests/fullscreen.test.ts': 36,
  'tests/workout-cards-rest-resume.test.ts': 24,
  'tests/coaching-programs.test.ts': 21,
  'tests/coach-evals-harness.test.ts': 19,
  'tests/workout-cards-warmups.test.ts': 18,
  'tests/muscle-strength.test.ts': 18,
  'tests/cards-shell-dashboard.test.ts': 18,
  'tests/shopping-undo.test.ts': 15,
  'tests/household.test.ts': 14,
  'tests/friends.test.ts': 14,
  'tests/miniapp-browser.test.ts': 13,
  'tests/dashboard-view.test.ts': 13,
  'tests/share-card.test.ts': 11,
  'tests/review-notes-view.test.ts': 11,
  'tests/coaching.test.ts': 11,
  'tests/body.test.ts': 11,
  'tests/transfers.test.ts': 10,
  'tests/training-volume.test.ts': 10,
};
const DEFAULT = 3;

export class DurationSequencer extends BaseSequencer {
  /** Longest file first, each onto the runner with the least work so far. Every runner computes the same split from the same list. */
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const name = (f: TestSpecification) => relative(this.ctx.config.root, f.moduleId).split('\\').join('/');
    const weight = (f: TestSpecification) => SECONDS[name(f)] ?? DEFAULT;
    const ordered = [...files].sort((a, b) => weight(b) - weight(a) || (name(a) < name(b) ? -1 : 1));
    const load: number[] = Array.from({ length: count }, () => 0);
    const mine: TestSpecification[] = [];
    for (const f of ordered) {
      const lightest = load.indexOf(Math.min(...load));
      load[lightest]! += weight(f);
      if (lightest === index - 1) mine.push(f);
    }
    return mine;
  }
}
