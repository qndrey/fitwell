// What `npm run coach:eval -- --run --save-replies` keeps of a run, so two runs can be read side by side afterwards (compare.ts). Pure: no files, no model.
// Nothing secret goes in: no key, no request, only what the person wrote, what the coach said, and which tools ran.
import type { Tier } from '../../src/coach/router';
import type { Block } from '../../src/coach/types';
import type { Outcome, Scenario, Turn } from './harness';

export interface SavedReply {
  /** What the person would read. */
  text: string;
  /** For a change that waited for a yes: the line the app shows under the text ("what will really run"). */
  action?: string;
}

export interface SavedTool {
  name: string;
  /** `ran`, or `stopped`: it waited for a yes that never came, was turned down, or failed. */
  status: 'ran' | 'stopped';
}

export interface SavedScenario {
  id: string;
  title: string;
  tier: Tier;
  model: string;
  /** What the person wrote, in order; a photo is `[photo]`, a tap on Yes or No is `[taps Yes]`. */
  turns: string[];
  replies: SavedReply[];
  tools: SavedTool[];
  /** The fast model passed the message on (or refused it): there is no reply to read. */
  handedOver: 'hand_over' | 'refusal' | null;
  passed: boolean;
}

export interface SavedRun {
  version: 1;
  tier: Tier;
  model: string;
  /** YYYY-MM-DD. */
  date: string;
  /** Which run of the day this is (1 for the first): two runs on one day do not overwrite each other. */
  run: number;
  scenarios: SavedScenario[];
}

/** One turn as words: what the person wrote, or what they tapped. Photos are not kept. */
export function turnText(turn: Turn): string {
  if (typeof turn === 'string') return turn;
  if (Array.isArray(turn)) {
    const words = (turn as Block[]).flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' ').trim();
    return `[photo]${words ? ` ${words}` : ''}`;
  }
  return `[taps ${turn.answer === 'yes' ? 'Yes' : 'No'}]`;
}

/** The replies of a transcript, a confirmation's action line attached to the reply that asked for it. */
export function repliesOf(t: Outcome['transcript']): SavedReply[] {
  const waiting = [...t.confirms];
  return t.replies.map((text) => {
    const i = waiting.findIndex((c) => c.text === text);
    if (i === -1) return { text };
    const [c] = waiting.splice(i, 1);
    return { text, action: c!.action };
  });
}

export function savedScenario(scenario: Scenario, tier: Tier, model: string, outcome: Outcome): SavedScenario {
  const t = outcome.transcript;
  return {
    id: scenario.id,
    title: scenario.title,
    tier,
    model,
    turns: scenario.turns.map(turnText),
    replies: repliesOf(t),
    tools: t.calls.map((c) => ({ name: c.name, status: c.executed ? 'ran' : 'stopped' })),
    handedOver: t.handedOver,
    passed: outcome.passed,
  };
}

export const runFileName = (tier: Tier, model: string, date: string, run: number, ext: 'json' | 'md') => `${tier}-${model}-${date}${run > 1 ? `-${run}` : ''}.${ext}`;

/** The run number for a new file: the first one of the day is 1, and each later one is the next free number. `existing` is the file names already in the folder. */
export function nextRunNumber(existing: string[], tier: Tier, model: string, date: string): number {
  let run = 1;
  while (existing.includes(runFileName(tier, model, date, run, 'json')) || existing.includes(runFileName(tier, model, date, run, 'md'))) run++;
  return run;
}

export function buildRun(tier: Tier, model: string, date: string, run: number, scenarios: SavedScenario[]): SavedRun {
  return { version: 1, tier, model, date, run, scenarios };
}

/** Reads a saved run and refuses what is not one, with a reason a person can act on. */
export function parseRun(text: string, name = 'the file'): SavedRun {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`${name} is not JSON.`);
  }
  const r = data as Partial<SavedRun> | null;
  if (!r || r.version !== 1 || typeof r.model !== 'string' || !Array.isArray(r.scenarios)) throw new Error(`${name} is not a saved run (made with --save-replies).`);
  return r as SavedRun;
}
