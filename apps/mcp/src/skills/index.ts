// Fitwell's skills, served over MCP (the Skills extension, SEP-2640): short instructions a host can load for a task. One folder per skill; a Worker
// has no filesystem, so each file is imported here (tests/skills.test.ts fails when a folder is missing).
import { memorySkillFiles, SkillsExtension, type SkillCatalog } from '@modelcontextprotocol/server/ext/skills';
import coaching from './coaching/SKILL.md';
import friendsAndHousehold from './friends-and-household/SKILL.md';
import gettingStarted from './getting-started/SKILL.md';
import logFood from './log-food/SKILL.md';
import planWeek from './plan-week/SKILL.md';
import train from './train/SKILL.md';
import weeklyReview from './weekly-review/SKILL.md';

export const SKILL_FILES: Record<string, string> = {
  'coaching/SKILL.md': coaching,
  'friends-and-household/SKILL.md': friendsAndHousehold,
  'getting-started/SKILL.md': gettingStarted,
  'log-food/SKILL.md': logFood,
  'plan-week/SKILL.md': planWeek,
  'train/SKILL.md': train,
  'weekly-review/SKILL.md': weeklyReview,
};

let catalog: Promise<SkillCatalog> | undefined;
/** Built once (hashing the files is async) and shared by every server: a skill is the same for everyone and holds no personal data. */
export const skills = () => (catalog ??= SkillsExtension.load(memorySkillFiles(SKILL_FILES), { strict: true, cacheHint: { ttlMs: 3_600_000, cacheScope: 'public' } }));
