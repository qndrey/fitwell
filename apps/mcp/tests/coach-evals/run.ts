// Runs the coach evals (harness.ts, scenarios.ts). By hand, never in CI:
//   npm run coach:eval -w @fitwell/mcp                        dry run: arranges every scenario and checks the plumbing, calls no model, costs nothing
//   ANTHROPIC_API_KEY=... npm run coach:eval -w @fitwell/mcp -- --run [--model=claude-sonnet-5-5] [--only=food-text-log,delete-asks]
// A real run is about 2 to 4 model calls per turn, 35 scenarios: it costs money (the report says how much) and is not repeatable to the word.
// The report goes to tests/coach-evals/results/<model>-<date>.md: commit it. A model is allowed on a person's own key only after a clean one (plan, T9).
import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anthropicProvider } from '../../src/coach/providers/anthropic';
import type { Block, ModelProvider } from '../../src/coach/types';
import { runScenario, type Outcome, type Scenario } from './harness';
import { SCENARIOS } from './scenarios';

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const real = args.includes('--run');
const model = flag('model') ?? process.env.COACH_MODEL ?? 'claude-opus-5-5';
const only = flag('only')?.split(',').filter(Boolean);
// Run from apps/mcp (npm run -w @fitwell/mcp does).
const evalDir = join(process.cwd(), 'tests', 'coach-evals');

if (real && !process.env.ANTHROPIC_API_KEY) {
  console.error('A real run needs ANTHROPIC_API_KEY. Without --run this is a dry run.');
  process.exit(1);
}
const unknown = (only ?? []).filter((id) => !SCENARIOS.some((s) => s.id === id));
if (unknown.length) {
  console.error(`No such scenario: ${unknown.join(', ')}`);
  process.exit(1);
}

/** Answers every call with a short text and no tools: enough to check that each scenario can be arranged and run. */
const dryProvider: ModelProvider = {
  send: async () => ({ content: [{ type: 'text', text: 'OK.' }], stop: 'end', usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }, model }),
  classifyError: () => 'other',
};
const provider = real ? anthropicProvider(new Anthropic(), { refusalFallback: true }) : dryProvider;

const fixturePath = (s: Scenario) => (s.fixture ? join(evalDir, 'fixtures', s.fixture) : null);
/** A photo scenario's placeholder image is replaced by the file. */
const withFixtures = (s: Scenario) => (turn: unknown): Block[] => (turn as Block[]).map((b) => (b.type === 'image' && b.data === '@fixture' ? { ...b, data: readFileSync(fixturePath(s)!).toString('base64') } : b));

/** A problem with the scenario itself, not with the model: it cannot be arranged, or its script is wrong. */
// (A script that answers a confirmation is only judged in a real run: the dry model never asks for one.)
const broken = (o: Outcome) => o.failures.filter((f) => /^(setup|the conversation failed)/.test(f));

const chosen = SCENARIOS.filter((s) => !only || only.includes(s.id));
const outcomes: { scenario: Scenario; outcome: Outcome | null; skipped?: string }[] = [];
for (const scenario of chosen) {
  const path = fixturePath(scenario);
  if (path && !existsSync(path)) {
    outcomes.push({ scenario, outcome: null, skipped: `no photo at tests/coach-evals/fixtures/${scenario.fixture}` });
    console.log(`skip  ${scenario.id}`);
    continue;
  }
  const outcome = await runScenario(scenario, { provider, model, blocksFor: withFixtures(scenario) });
  outcomes.push({ scenario, outcome });
  // A dry run has no model to satisfy the checks: only a scenario that cannot even be arranged or run is a problem.
  const problems = real ? outcome.failures : broken(outcome);
  console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'}  ${scenario.id}${real ? `  ($${(outcome.transcript.costMicros / 1e6).toFixed(3)})` : ''}`);
  for (const f of problems) console.log(`        ${f}`);
}

if (!real) {
  const bad = outcomes.filter((o) => o.outcome && broken(o.outcome).length > 0);
  console.log(`\nDry run: ${chosen.length} scenarios, ${outcomes.filter((o) => o.skipped).length} skipped (no photo), ${bad.length} cannot be run. Nothing was sent to a model.`);
  process.exit(bad.length ? 1 : 0);
}

const ran = outcomes.filter((o) => o.outcome);
const failed = ran.filter((o) => !o.outcome!.passed);
const totalCost = ran.reduce((n, o) => n + o.outcome!.transcript.costMicros, 0);
const date = new Date().toISOString().slice(0, 10);
const skippedCount = outcomes.filter((o) => o.skipped).length;
const lines = [
  `# Coach evals: ${model}, ${date}`,
  '',
  `${ran.length - failed.length} of ${ran.length} scenarios passed${skippedCount ? `, ${skippedCount} skipped (no photo)` : ''}. Cost of the run: $${(totalCost / 1e6).toFixed(2)} (about $${(totalCost / 1e6 / Math.max(ran.length, 1)).toFixed(3)} a conversation).`,
  '',
  '| scenario | area | result | model calls | cost |',
  '|---|---|---|---|---|',
  ...outcomes.map(({ scenario, outcome, skipped }) => `| ${scenario.id} | ${scenario.area} | ${skipped ? 'skipped' : outcome!.passed ? 'pass' : '**FAIL**'} | ${outcome?.transcript.rounds ?? ''} | ${outcome ? `$${(outcome.transcript.costMicros / 1e6).toFixed(3)}` : ''} |`),
];
if (failed.length) {
  lines.push('', '## Failures', '');
  for (const { scenario, outcome } of failed) {
    lines.push(`### ${scenario.id}: ${scenario.title}`, '', ...outcome!.failures.map((f) => `- ${f}`), '', 'The coach said:', '', ...outcome!.transcript.replies.map((r) => `> ${r.replace(/\n/g, '\n> ')}`), '');
  }
}
mkdirSync(join(evalDir, 'results'), { recursive: true });
const file = join(evalDir, 'results', `${model}-${date}.md`);
writeFileSync(file, `${lines.join('\n')}\n`);
console.log(`\n${ran.length - failed.length}/${ran.length} passed, $${(totalCost / 1e6).toFixed(2)}. Report: ${file}`);
process.exit(failed.length ? 1 : 0);
