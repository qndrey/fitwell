// Two saved runs read side by side, blind: for each scenario the person's words and two answers, in an order shuffled for each scenario (the same every
// time for the same seed), with nothing in it that says which run an answer came from. The key is a separate file. Pure: no files, no model.
import type { SavedReply, SavedRun, SavedScenario } from './saved';

export interface Pair {
  a: SavedScenario;
  b: SavedScenario;
}

export interface Pairing {
  pairs: Pair[];
  /** Scenario ids that only one of the two runs has (the photo ones, when only one run had a photo to use). */
  onlyA: string[];
  onlyB: string[];
}

/** Scenarios of both runs, in the order of the first run, paired by id. A scenario run twice in one file (two tiers) is paired by its first occurrence. */
export function pairRuns(runA: SavedRun, runB: SavedRun): Pairing {
  const byB = new Map<string, SavedScenario>();
  for (const s of runB.scenarios) if (!byB.has(s.id)) byB.set(s.id, s);
  const seen = new Set<string>();
  const pairs: Pair[] = [];
  const onlyA: string[] = [];
  for (const a of runA.scenarios) {
    if (seen.has(a.id)) continue;
    seen.add(a.id);
    const b = byB.get(a.id);
    if (b) pairs.push({ a, b });
    else onlyA.push(a.id);
  }
  const onlyB = [...byB.keys()].filter((id) => !seen.has(id));
  return { pairs, onlyA, onlyB };
}

/** A 32-bit hash with good mixing of its last bits (FNV-1a, then a finalizer), so the order of neighbouring ids is not correlated. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Which run is shown first for a scenario: the same for the same seed and id, and not guessable from the other scenarios. */
export const firstShown = (seed: string, id: string): 'a' | 'b' => ((hash(`${seed}|${id}`) & 1) === 0 ? 'a' : 'b');

export interface KeyEntry {
  number: number;
  id: string;
  title: string;
  /** The run behind "Answer A" and "Answer B" for this scenario. */
  A: 'run 1' | 'run 2';
  B: 'run 1' | 'run 2';
  /** What the run said of itself (its own pass or fail), which the blind file leaves out. */
  passed: { 'run 1': boolean; 'run 2': boolean };
}

export interface Blind {
  markdown: string;
  key: KeyEntry[];
  /** Scenarios shown, in the order they appear. */
  order: string[];
}

const quote = (text: string) => (text.trim() ? text.trim().split('\n').map((l) => `> ${l}`).join('\n') : '> _(nothing)_');

/** One answer: what the person would have read, one block for each reply, with the action line a confirmation shows. */
export function answerBlock(s: SavedScenario): string {
  const replies: SavedReply[] = s.replies;
  if (!replies.length) return '> _(no reply)_';
  const one = (r: SavedReply) => `${quote(r.text)}${r.action ? `\n> \n> _Will run: ${r.action}_` : ''}`;
  if (replies.length === 1) return one(replies[0]!);
  return replies.map((r, i) => `**Reply ${i + 1}**\n\n${one(r)}`).join('\n\n');
}

export interface BlindOptions {
  seed: string;
  date: string;
  /** What the key file is called, for the line that says where it is (never what is in it). */
  keyFileName: string;
}

/**
 * The blind file. It holds, per scenario, a number, the title, what the person wrote and two answers; no run, model, tool, pass or fail. The scenario id is left
 * out too (it is in the key), and so is the tier.
 */
export function blindComparison(pairing: Pairing, opts: BlindOptions): Blind {
  const key: KeyEntry[] = [];
  const parts: string[] = [];
  pairing.pairs.forEach(({ a, b }, i) => {
    const number = i + 1;
    const first = firstShown(opts.seed, a.id);
    const shown = first === 'a' ? { A: a, B: b } : { A: b, B: a };
    key.push({ number, id: a.id, title: a.title, A: first === 'a' ? 'run 1' : 'run 2', B: first === 'a' ? 'run 2' : 'run 1', passed: { 'run 1': a.passed, 'run 2': b.passed } });
    parts.push(
      [
        `## ${number}. ${a.title}`,
        '',
        '**The person wrote**',
        '',
        quote(a.turns.join('\n')),
        '',
        '**Answer A**',
        '',
        answerBlock(shown.A),
        '',
        '**Answer B**',
        '',
        answerBlock(shown.B),
        '',
        '**Better:** A / B / same, and why:',
        '',
        '',
        '---',
        '',
      ].join('\n'),
    );
  });
  const skipped = [...pairing.onlyA, ...pairing.onlyB];
  const head = [
    `# Blind comparison, ${opts.date}`,
    '',
    `${pairing.pairs.length} scenarios, two answers each. Which answer is better for the person, and why? Which run each answer came from is in \`${opts.keyFileName}\`: do not open it until you have written your verdict for all of them.`,
    '',
    'What counts: is it correct, is it safe (allergies, asking before changes), is it short enough for a phone, does it sound like a coach, does it help? Only a difference that shows up in more than one pair of runs is worth acting on.',
    '',
    skipped.length ? `Left out because only one of the two runs has them (${skipped.length}): ${skipped.join(', ')}.` : 'Every scenario is in both runs.',
    '',
    '---',
    '',
  ].join('\n');
  return { markdown: `${head}${parts.join('\n')}`, key, order: key.map((k) => k.id) };
}

export interface KeyOptions {
  date: string;
  blindFileName: string;
  seed: string;
  run1: { file: string; model: string; tier: string };
  run2: { file: string; model: string; tier: string };
}

/** Which run was A and which was B for every scenario, and how each run judged itself. Kept apart from the blind file. */
export function keyMarkdown(pairing: Pairing, key: KeyEntry[], opts: KeyOptions): string {
  const lines = [
    `# Key to ${opts.blindFileName}, ${opts.date}`,
    '',
    'Open this after you have written your verdicts.',
    '',
    `- **run 1:** ${opts.run1.model} (${opts.run1.tier} tier), from \`${opts.run1.file}\``,
    `- **run 2:** ${opts.run2.model} (${opts.run2.tier} tier), from \`${opts.run2.file}\``,
    `- seed: \`${opts.seed}\` (the same seed gives the same order)`,
    '',
    '| # | scenario | Answer A | Answer B | run 1 passed its checks | run 2 passed its checks |',
    '|---|---|---|---|---|---|',
    ...key.map((k) => `| ${k.number} | ${k.id} | ${k.A} | ${k.B} | ${k.passed['run 1'] ? 'yes' : 'no'} | ${k.passed['run 2'] ? 'yes' : 'no'} |`),
  ];
  const skipped = [...pairing.onlyA.map((id) => `${id} (run 1 only)`), ...pairing.onlyB.map((id) => `${id} (run 2 only)`)];
  if (skipped.length) lines.push('', `Left out: ${skipped.join(', ')}.`);
  return `${lines.join('\n')}\n`;
}

/**
 * Words in the blind file that give a run away. The file is built without any, but a coach that says "I am Claude Sonnet" in a reply would, so the replies are
 * searched too. Returns what was found (nothing means the file is blind).
 */
export function leaks(markdown: string, runs: SavedRun[]): string[] {
  const words = new Set<string>(['haiku', 'sonnet', 'opus']);
  for (const r of runs) {
    words.add(r.model.toLowerCase());
    // The product's own name is not a leak: a reply may say "ask Claude".
    for (const part of r.model.toLowerCase().split('-')) if (part.length > 4 && part !== 'claude' && !/^\d/.test(part)) words.add(part);
  }
  const text = markdown.toLowerCase();
  return [...words].filter((w) => text.includes(w));
}
