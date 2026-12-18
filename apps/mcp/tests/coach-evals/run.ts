// Runs the coach evals (harness.ts, scenarios.ts). By hand, never in CI:
//   npm run coach:eval -w @fitwell/mcp                        dry run: arranges every scenario, calls no model, costs nothing
//   ANTHROPIC_API_KEY=... npm run coach:eval -w @fitwell/mcp -- --run [--tier=fast|smart] [--fast-model=claude-haiku-5-5] [--smart-model=claude-sonnet-5-5] [--only=food-text-log,delete-asks]
// --save-replies: also keep, next to each report, one JSON file with every scenario's turns, replies and tools (saved.ts), for `npm run coach:compare` to put two
// runs side by side. With it a second run on the same day gets its own number instead of overwriting the first. Without it nothing changes.
// Each scenario runs on the tier it must pass on (its `tier`: fast, smart, or both, the default), as routing would run it: that tier's model, and for the
// fast tier its short list of tools and hand_over. A real run is about 2 to 4 model calls per turn: it costs money (the report says how much) and is not
// repeatable to the word. One report per tier goes to tests/coach-evals/results/<tier>-<model>-<date>.md: commit them. A model counts as passing only on a clean run.
import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anthropicProvider } from '../../src/coach/providers/anthropic';
import { DEFAULT_FAST_MODEL, DEFAULT_SMART_MODEL } from '../../src/coach/runtime';
import type { Tier } from '../../src/coach/router';
import type { Block, ModelProvider } from '../../src/coach/types';
import { runScenario, type Outcome, type Scenario } from './harness';
import { buildRun, nextRunNumber, runFileName, savedScenario } from './saved';
import { SCENARIOS } from './scenarios';

const args = process.argv.slice(2);
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const real = args.includes('--run');
const only = flag('only')?.split(',').filter(Boolean);
const saveReplies = args.includes('--save-replies');
const tierFlag = flag('tier');
if (tierFlag && tierFlag !== 'fast' && tierFlag !== 'smart') {
  console.error('--tier is fast or smart.');
  process.exit(1);
}
const MODELS: Record<Tier, string> = {
  fast: flag('fast-model') ?? process.env.COACH_MODEL_FAST ?? DEFAULT_FAST_MODEL,
  smart: flag('smart-model') ?? process.env.COACH_MODEL_SMART ?? process.env.COACH_MODEL ?? DEFAULT_SMART_MODEL,
};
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
const dryProvider = (model: string): ModelProvider => ({
  send: async () => ({ content: [{ type: 'text', text: 'OK.' }], stop: 'end', usage: { inputTokens: 0, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }, model }),
  classifyError: () => 'other',
});
// The server-side refusal fallback belongs to the smart tier; the fast model has none (its refusals are handed over).
const providerFor = (tier: Tier): ModelProvider => (real ? anthropicProvider(new Anthropic(), { refusalFallback: tier === 'smart' }) : dryProvider(MODELS[tier]));

const fixturePath = (s: Scenario) => (s.fixture ? join(evalDir, 'fixtures', s.fixture) : null);
/** A photo scenario's placeholder image is replaced by the file. */
const withFixtures = (s: Scenario) => (turn: unknown): Block[] => (turn as Block[]).map((b) => (b.type === 'image' && b.data === '@fixture' ? { ...b, data: readFileSync(fixturePath(s)!).toString('base64') } : b));

/** A problem with the scenario itself, not with the model: it cannot be arranged, or its script is wrong. */
// (A script that answers a confirmation is only judged in a real run: the dry model never asks for one.)
const broken = (o: Outcome) => o.failures.filter((f) => /^(setup|the conversation failed)/.test(f));

const tiersOf = (s: Scenario): Tier[] => (s.tier === 'fast' ? ['fast'] : s.tier === 'smart' ? ['smart'] : ['fast', 'smart']);
const chosen = SCENARIOS.filter((s) => !only || only.includes(s.id));
interface Row {
  scenario: Scenario;
  tier: Tier;
  outcome: Outcome | null;
  skipped?: string;
}
const rows: Row[] = [];
for (const tier of ['fast', 'smart'] as const) {
  if (tierFlag && tierFlag !== tier) continue;
  for (const scenario of chosen.filter((s) => tiersOf(s).includes(tier))) {
    const path = fixturePath(scenario);
    if (path && !existsSync(path)) {
      rows.push({ scenario, tier, outcome: null, skipped: `no photo at tests/coach-evals/fixtures/${scenario.fixture}` });
      console.log(`skip  ${tier}  ${scenario.id}`);
      continue;
    }
    const outcome = await runScenario(scenario, { provider: providerFor(tier), model: MODELS[tier], tier, blocksFor: withFixtures(scenario) });
    rows.push({ scenario, tier, outcome });
    // A dry run has no model to satisfy the checks: only a scenario that cannot even be arranged or run is a problem.
    const problems = real ? outcome.failures : broken(outcome);
    console.log(`${problems.length === 0 ? 'ok  ' : 'FAIL'}  ${tier}  ${scenario.id}${real ? `  ($${(outcome.transcript.costMicros / 1e6).toFixed(3)})` : ''}`);
    for (const f of problems) console.log(`        ${f}`);
  }
}

if (!real) {
  const bad = rows.filter((r) => r.outcome && broken(r.outcome).length > 0);
  console.log(`\nDry run: ${rows.length} runs of ${chosen.length} scenarios, ${rows.filter((r) => r.skipped).length} skipped (no photo), ${bad.length} cannot be run. Nothing was sent to a model.`);
  process.exit(bad.length ? 1 : 0);
}

const date = new Date().toISOString().slice(0, 10);
mkdirSync(join(evalDir, 'results'), { recursive: true });
let anyFailed = false;
for (const tier of ['fast', 'smart'] as const) {
  const mine = rows.filter((r) => r.tier === tier);
  if (!mine.length) continue;
  const ran = mine.filter((r) => r.outcome);
  const failed = ran.filter((r) => !r.outcome!.passed);
  anyFailed ||= failed.length > 0;
  const totalCost = ran.reduce((n, r) => n + r.outcome!.transcript.costMicros, 0);
  const skippedCount = mine.filter((r) => r.skipped).length;
  const lines = [
    `# Coach evals, ${tier} tier: ${MODELS[tier]}, ${date}`,
    '',
    `${ran.length - failed.length} of ${ran.length} scenarios passed${skippedCount ? `, ${skippedCount} skipped (no photo)` : ''}. Cost of the run: $${(totalCost / 1e6).toFixed(2)} (about $${(totalCost / 1e6 / Math.max(ran.length, 1)).toFixed(3)} a conversation).`,
    '',
    '| scenario | area | result | model calls | cost |',
    '|---|---|---|---|---|',
    ...mine.map(({ scenario, outcome, skipped }) => `| ${scenario.id} | ${scenario.area} | ${skipped ? 'skipped' : outcome!.passed ? 'pass' : '**FAIL**'} | ${outcome?.transcript.rounds ?? ''} | ${outcome ? `$${(outcome.transcript.costMicros / 1e6).toFixed(3)}` : ''} |`),
  ];
  if (failed.length) {
    lines.push('', '## Failures', '');
    for (const { scenario, outcome } of failed) {
      const t = outcome!.transcript;
      // What it did, not only what it said: a reply of nothing means little without the tools it ran (or the hand-over that ended the turn).
      const did = [`Tools: ${t.calls.length ? t.calls.map((c) => `${c.name}${c.executed ? '' : ' (not run)'}`).join(', ') : 'none'}`, `Model calls: ${t.rounds}`, ...(t.handedOver ? [`Handed over: ${t.handedOver}`] : [])];
      lines.push(`### ${scenario.id}: ${scenario.title}`, '', ...outcome!.failures.map((f) => `- ${f}`), '', ...did.map((d) => `_${d}_`), '', 'The coach said:', '', ...t.replies.map((r) => `> ${r.replace(/\n/g, '\n> ')}`), '');
    }
  }
  // With --save-replies a run keeps its own number, so a second run of the day does not overwrite the first (report and replies share it).
  const run = saveReplies ? nextRunNumber(readdirSync(join(evalDir, 'results')), tier, MODELS[tier], date) : 1;
  const file = join(evalDir, 'results', saveReplies ? runFileName(tier, MODELS[tier], date, run, 'md') : `${tier}-${MODELS[tier]}-${date}.md`);
  writeFileSync(file, `${lines.join('\n')}\n`);
  if (saveReplies) {
    const json = join(evalDir, 'results', runFileName(tier, MODELS[tier], date, run, 'json'));
    writeFileSync(json, `${JSON.stringify(buildRun(tier, MODELS[tier], date, run, ran.map((r) => savedScenario(r.scenario, tier, MODELS[tier], r.outcome!))), null, 2)}\n`);
    console.log(`${tier}: replies saved: ${json}`);
  }
  console.log(`\n${tier}: ${ran.length - failed.length}/${ran.length} passed, $${(totalCost / 1e6).toFixed(2)}. Report: ${file}`);
}
process.exit(anyFailed ? 1 : 0);
