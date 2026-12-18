// Reads two runs saved by `npm run coach:eval -- --run --save-replies` and writes a BLIND side-by-side for a person to judge:
//   npm run coach:compare -- <run1.json> <run2.json> [--seed=text] [--judge [--judge-model=id] [--yes]]
// Writes, in tests/coach-evals/results/: compare-<date>.md (the blind file), compare-<date>.key.md (which run was A or B), and with --judge a model's second
// opinion (compare-<date>.judge.md). Without --judge nothing is sent to a model and nothing costs anything. Files named by number and day never overwrite.
import Anthropic from '@anthropic-ai/sdk';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { costMicros } from '../../src/coach/pricing';
import { blindComparison, firstShown, keyMarkdown, leaks, pairRuns } from './compare';
import { estimateJudgeCost, judgeMarkdown, judgePrompt, JUDGE_SYSTEM, parseJudgement, pickJudgeModel, type Judged } from './judge';
import { parseRun, type SavedRun } from './saved';

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith('--'));
const flag = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const has = (name: string) => args.includes(`--${name}`);
const evalDir = join(process.cwd(), 'tests', 'coach-evals');
const resultsDir = join(evalDir, 'results');

if (files.length !== 2) {
  console.error('Two saved runs are needed: npm run coach:compare -- <run1.json> <run2.json>\n(made with `npm run coach:eval -- --run --save-replies`, in tests/coach-evals/results/)');
  process.exit(1);
}

function load(file: string): { run: SavedRun; name: string } {
  const path = existsSync(file) ? file : join(resultsDir, file);
  if (!existsSync(path)) {
    console.error(`No such file: ${file}`);
    process.exit(1);
  }
  try {
    return { run: parseRun(readFileSync(path, 'utf8'), basename(path)), name: basename(path) };
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
const [r1, r2] = [load(files[0]!), load(files[1]!)];
const seed = flag('seed') ?? 'fitwell';
const date = new Date().toISOString().slice(0, 10);
mkdirSync(resultsDir, { recursive: true });

// A number for the day, so a second comparison does not overwrite the first.
let n = 1;
const stem = () => `compare-${date}${n > 1 ? `-${n}` : ''}`;
while (['.md', '.key.md', '.judge.md'].some((ext) => existsSync(join(resultsDir, `${stem()}${ext}`)))) n++;
const blindFileName = `${stem()}.md`;
const keyFileName = `${stem()}.key.md`;

const pairing = pairRuns(r1.run, r2.run);
if (!pairing.pairs.length) {
  console.error('The two runs have no scenario in common.');
  process.exit(1);
}
const blind = blindComparison(pairing, { seed, date, keyFileName });
writeFileSync(join(resultsDir, blindFileName), blind.markdown);
writeFileSync(
  join(resultsDir, keyFileName),
  keyMarkdown(pairing, blind.key, { date, blindFileName, seed, run1: { file: r1.name, model: r1.run.model, tier: r1.run.tier }, run2: { file: r2.name, model: r2.run.model, tier: r2.run.tier } }),
);
console.log(`${pairing.pairs.length} scenarios paired${pairing.onlyA.length + pairing.onlyB.length ? `, ${pairing.onlyA.length + pairing.onlyB.length} left out (only in one run)` : ''}.`);
console.log(`Blind file: ${join(resultsDir, blindFileName)}`);
console.log(`Key (do not open before you have judged): ${join(resultsDir, keyFileName)}`);
const leaked = leaks(blind.markdown, [r1.run, r2.run]);
if (leaked.length) console.warn(`\nWarning: a reply in the blind file mentions ${leaked.join(', ')}, which could give a run away. Read with that in mind.`);

if (has('judge')) {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('\n--judge needs ANTHROPIC_API_KEY. The blind file is written without it.');
    process.exit(1);
  }
  const judgeModel = pickJudgeModel([r1.run.model, r2.run.model], flag('judge-model'));
  const prompts = pairing.pairs.map((p) => judgePrompt(p, firstShown(seed, p.a.id)));
  const est = estimateJudgeCost(prompts, judgeModel);
  console.log(`\nSecond opinion: ${judgeModel} will read ${prompts.length} pairs blind, about ${est.inputTokens.toLocaleString('en-US')} tokens in and ${est.outputTokens.toLocaleString('en-US')} out: roughly ${est.usd === null ? 'an unknown amount (no price known for that model)' : `$${est.usd.toFixed(2)}`}. It only flags pairs worth a closer look; it decides nothing.`);
  let go = has('yes');
  if (!go) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    go = /^y(es)?$/i.test((await rl.question('Go on? [y/N] ')).trim());
    rl.close();
  }
  if (!go) {
    console.log('Not judged. The blind file and the key are written.');
    process.exit(0);
  }
  const client = new Anthropic();
  let spent = 0;
  const judged: Judged[] = [];
  for (const [i, prompt] of prompts.entries()) {
    const entry = blind.key[i]!;
    try {
      const res = await client.messages.create({ model: judgeModel, max_tokens: 500, system: JUDGE_SYSTEM, messages: [{ role: 'user', content: prompt }] });
      spent += costMicros(judgeModel, { inputTokens: res.usage.input_tokens, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: res.usage.output_tokens }) ?? 0;
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
      judged.push({ entry, judgement: parseJudgement(text) });
    } catch (e) {
      console.error(`  ${entry.number}. ${entry.id}: the judge did not answer (${e instanceof Error ? e.message.slice(0, 120) : 'error'})`);
      judged.push({ entry, judgement: null });
    }
  }
  const judgeFileName = `${stem()}.judge.md`;
  writeFileSync(join(resultsDir, judgeFileName), `${judgeMarkdown(judged, { date, judgeModel, blindFileName })}\n`);
  console.log(`Judge file: ${join(resultsDir, judgeFileName)}  (cost: $${(spent / 1e6).toFixed(2)})`);
}
