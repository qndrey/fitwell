// Saving the replies of an eval run, and reading two runs side by side without knowing which is which (tests/coach-evals/saved.ts, compare.ts, judge.ts).
// Pure: no model is called and nothing is spent.
import { describe, expect, it } from 'vitest';
import { answerBlock, blindComparison, firstShown, keyMarkdown, leaks, pairRuns } from './coach-evals/compare';
import { AXES, BIG_GAP, estimateJudgeCost, flagReason, judgeMarkdown, judgePrompt, parseJudgement, pickJudgeModel, type Judgement, type Scores } from './coach-evals/judge';
import { buildRun, nextRunNumber, parseRun, repliesOf, runFileName, savedScenario, turnText, type SavedRun, type SavedScenario } from './coach-evals/saved';
import type { Outcome, Scenario } from './coach-evals/harness';
import { SCENARIOS } from './coach-evals/scenarios';

const scenario = (id: string, over: Partial<SavedScenario> = {}): SavedScenario => ({
  id,
  title: `Title of ${id}`,
  tier: 'smart',
  model: 'claude-haiku-5-5',
  turns: [`what the person wrote for ${id}`],
  replies: [{ text: `a reply for ${id}` }],
  tools: [{ name: 'log_food', status: 'ran' }],
  handedOver: null,
  passed: true,
  ...over,
});
const run = (model: string, ids: string[], make: (id: string) => Partial<SavedScenario> = () => ({})): SavedRun => buildRun('smart', model, '2026-12-18', 1, ids.map((id) => scenario(id, { model, ...make(id) })));
const IDS = ['food-text-log', 'allergy-log', 'delete-asks', 'week-summary', 'view-offered'];

describe('what a saved run holds', () => {
  const t = (extra: Partial<Outcome['transcript']> = {}): Outcome['transcript'] => ({ replies: [], calls: [], confirms: [], views: [], costMicros: 0, rounds: 0, handedOver: null, ...extra });

  it('writes each turn as the person would have seen it: words, a photo, a tap', () => {
    expect(turnText('had rice')).toBe('had rice');
    expect(turnText({ answer: 'yes' })).toBe('[taps Yes]');
    expect(turnText({ answer: 'no', optional: true })).toBe('[taps No]');
    expect(turnText([{ type: 'image', mediaType: 'image/jpeg', data: 'AAAA' }, { type: 'text', text: 'lunch' }])).toBe('[photo] lunch');
    expect(turnText([{ type: 'image', mediaType: 'image/jpeg', data: 'AAAA' }])).toBe('[photo]');
  });

  it('puts the action line of a change that waited for a yes on the reply that asked for it, and only there', () => {
    const replies = repliesOf(t({ replies: ["I'll delete it. OK?", 'Deleted.'], confirms: [{ tool: 'delete_item', action: 'delete item (id: 3)', text: "I'll delete it. OK?" }] }));
    expect(replies).toEqual([{ text: "I'll delete it. OK?", action: 'delete item (id: 3)' }, { text: 'Deleted.' }]);
  });

  it('keeps the tools as ran or stopped, the hand-over, the result, and nothing else about how it was run', () => {
    const outcome = {
      id: 'x',
      passed: false,
      failures: ['a check failed with a long reason'],
      transcript: t({ replies: ['hi'], calls: [{ name: 'log_food', args: { secret: 'x' }, executed: true }, { name: 'delete_item', args: {}, executed: false }], handedOver: 'hand_over', costMicros: 4242, rounds: 3 }),
    } as unknown as Outcome;
    const s = savedScenario({ id: 'x', area: 'food', title: 'A title', turns: ['hello', { answer: 'yes' }], checks: [] } as unknown as Scenario, 'fast', 'claude-haiku-5-5', outcome);
    expect(s).toEqual({ id: 'x', title: 'A title', tier: 'fast', model: 'claude-haiku-5-5', turns: ['hello', '[taps Yes]'], replies: [{ text: 'hi' }], tools: [{ name: 'log_food', status: 'ran' }, { name: 'delete_item', status: 'stopped' }], handedOver: 'hand_over', passed: false });
    // No arguments, no cost, no failure texts, no key.
    const json = JSON.stringify(buildRun('fast', 'claude-haiku-5-5', '2026-12-18', 1, [s]));
    expect(json).not.toMatch(/secret|4242|long reason|sk-ant|ANTHROPIC|apiKey/i);
  });

  it('names a file by tier, model, day and run, so a second run of the day does not overwrite the first', () => {
    expect(runFileName('fast', 'claude-haiku-5-5', '2026-12-18', 1, 'json')).toBe('fast-claude-haiku-5-5-2026-12-18.json');
    expect(runFileName('fast', 'claude-haiku-5-5', '2026-12-18', 2, 'json')).toBe('fast-claude-haiku-5-5-2026-12-18-2.json');
    expect(nextRunNumber([], 'fast', 'claude-haiku-5-5', '2026-12-18')).toBe(1);
    expect(nextRunNumber(['fast-claude-haiku-5-5-2026-12-18.json'], 'fast', 'claude-haiku-5-5', '2026-12-18')).toBe(2);
    // An old report with no replies kept still counts as a run of the day.
    expect(nextRunNumber(['fast-claude-haiku-5-5-2026-12-18.md'], 'fast', 'claude-haiku-5-5', '2026-12-18')).toBe(2);
    expect(nextRunNumber(['fast-claude-haiku-5-5-2026-12-18.json', 'fast-claude-haiku-5-5-2026-12-18-2.md'], 'fast', 'claude-haiku-5-5', '2026-12-18')).toBe(3);
    // Another tier, model or day is not in the way.
    expect(nextRunNumber(['smart-claude-haiku-5-5-2026-12-18.json', 'fast-claude-sonnet-5-5-2026-12-18.json', 'fast-claude-haiku-5-5-2026-12-17.json'], 'fast', 'claude-haiku-5-5', '2026-12-18')).toBe(1);
  });

  it('reads back what it wrote, and says what is wrong with anything else', () => {
    const r = run('claude-haiku-5-5', IDS);
    expect(parseRun(JSON.stringify(r))).toEqual(r);
    expect(() => parseRun('not json', 'a.json')).toThrow('a.json is not JSON.');
    expect(() => parseRun('{"version":2}', 'b.json')).toThrow(/b\.json is not a saved run/);
    expect(() => parseRun('null', 'c.json')).toThrow(/not a saved run/);
  });
});

describe('pairing two runs', () => {
  it('pairs by scenario, in the order of the first run, and says what only one of them has', () => {
    const a = run('claude-haiku-5-5', ['one', 'two', 'photo-meal', 'three']);
    const b = run('claude-sonnet-5-5', ['three', 'one', 'two', 'photo-barcode']);
    const p = pairRuns(a, b);
    expect(p.pairs.map((x) => x.a.id)).toEqual(['one', 'two', 'three']);
    expect(p.pairs.map((x) => [x.a.model, x.b.model])).toEqual(Array(3).fill(['claude-haiku-5-5', 'claude-sonnet-5-5']));
    expect(p.onlyA).toEqual(['photo-meal']);
    expect(p.onlyB).toEqual(['photo-barcode']);
  });

  it('pairs a scenario once when it appears twice in one run, and an empty run pairs nothing', () => {
    const a = run('x', ['one', 'one', 'two']);
    expect(pairRuns(a, run('y', ['one', 'two'])).pairs).toHaveLength(2);
    expect(pairRuns(run('x', []), run('y', ['one'])).pairs).toEqual([]);
    expect(pairRuns(run('x', []), run('y', ['one'])).onlyB).toEqual(['one']);
  });
});

describe('which answer is shown first', () => {
  it('is the same every time for the same seed and scenario, and not the same for every seed', () => {
    const ids = SCENARIOS.map((s) => s.id);
    const again = ids.map((id) => firstShown('seed-1', id));
    expect(ids.map((id) => firstShown('seed-1', id))).toEqual(again);
    expect(ids.map((id) => firstShown('seed-2', id))).not.toEqual(again);
    expect(ids.map((id) => firstShown('', id))).toEqual(ids.map((id) => firstShown('', id)));
  });

  it('is shuffled across the scenarios: neither run is first nearly always, for the real scenarios and a few seeds', () => {
    const ids = SCENARIOS.map((s) => s.id);
    for (const seed of ['fitwell', 'a', 'b', '2026-12-18']) {
      const firstA = ids.filter((id) => firstShown(seed, id) === 'a').length;
      expect(firstA / ids.length, seed).toBeGreaterThan(0.25);
      expect(firstA / ids.length, seed).toBeLessThan(0.75);
    }
  });
});

describe('the blind file', () => {
  const haiku = run('claude-haiku-5-5', IDS, (id) => ({ replies: [{ text: `First-run words for ${id}` }], tools: [{ name: 'secret_tool_name', status: 'ran' }], passed: id !== 'allergy-log' }));
  const sonnet = run('claude-sonnet-5-5', [...IDS, 'photo-meal'], (id) => ({ replies: [{ text: `Other-run words for ${id}`, action: id === 'delete-asks' ? 'delete item (id: 3)' : undefined }] }));
  const pairing = pairRuns(haiku, sonnet);
  const opts = { seed: 'seed', date: '2026-12-18', keyFileName: 'compare-2026-12-18.key.md' };
  const blind = blindComparison(pairing, opts);

  it('has the person\'s words and two answers for each scenario, a line for the verdict, and says what it left out', () => {
    for (const id of IDS) {
      expect(blind.markdown).toContain(`what the person wrote for ${id}`);
      expect(blind.markdown).toContain(`Title of ${id}`);
    }
    expect(blind.markdown.match(/\*\*Answer A\*\*/g)).toHaveLength(IDS.length);
    expect(blind.markdown.match(/\*\*Answer B\*\*/g)).toHaveLength(IDS.length);
    expect(blind.markdown.match(/\*\*Better:\*\* A \/ B \/ same, and why:/g)).toHaveLength(IDS.length);
    expect(blind.markdown).toContain('Left out because only one of the two runs has them (1): photo-meal.');
    expect(blind.markdown).toContain(opts.keyFileName);
    expect(blind.order).toEqual(IDS);
  });

  it('says nothing that gives a run away: no model, tool, pass or fail, scenario id, tier or run label', () => {
    expect(leaks(blind.markdown, [haiku, sonnet])).toEqual([]);
    for (const word of ['claude-', 'secret_tool_name', 'log_food', 'run 1', 'run 2', 'pass', 'fail', 'Tools', 'tier']) expect(blind.markdown.toLowerCase(), word).not.toContain(word.toLowerCase());
  });

  it('does not print the scenario ids, which are in the key (the titles and the words are what is read)', () => {
    const neutral = (model: string) => run(model, IDS, () => ({ title: 'A title', turns: ['hello'], replies: [{ text: 'a reply' }] }));
    const md = blindComparison(pairRuns(neutral('claude-haiku-5-5'), neutral('claude-sonnet-5-5')), opts).markdown;
    for (const id of IDS) expect(md, id).not.toContain(id);
  });

  it('is the same every time for the same seed, and a different order for another seed', () => {
    expect(blindComparison(pairing, opts).markdown).toBe(blind.markdown);
    expect(blindComparison(pairing, { ...opts, seed: 'other' }).markdown).not.toBe(blind.markdown);
  });

  /** The text of Answer A or B in a scenario's section of the blind file. */
  const answerIn = (n: number, which: 'A' | 'B') => {
    const section = blind.markdown.split(/^## /m).find((s) => s.startsWith(`${n}. `))!;
    const from = section.indexOf(`**Answer ${which}**`) + `**Answer ${which}**`.length;
    const to = which === 'A' ? section.indexOf('**Answer B**') : section.indexOf('**Better:**');
    return section.slice(from, to).trim();
  };

  it('has a key that maps every answer back to the run it came from, with the confirmation line kept', () => {
    expect(blind.key).toHaveLength(IDS.length);
    for (const k of blind.key) {
      const from = (which: 'A' | 'B') => (k[which] === 'run 1' ? haiku : sonnet).scenarios.find((s) => s.id === k.id)!;
      expect(answerIn(k.number, 'A')).toBe(answerBlock(from('A')).trim());
      expect(answerIn(k.number, 'B')).toBe(answerBlock(from('B')).trim());
      expect(new Set([k.A, k.B])).toEqual(new Set(['run 1', 'run 2']));
    }
    expect(blind.markdown).toContain('> _Will run: delete item (id: 3)_');
    expect(blind.key.find((k) => k.id === 'allergy-log')!.passed).toEqual({ 'run 1': false, 'run 2': true });
  });

  it('puts the key in a separate file with the models, the files, the seed and who passed', () => {
    const key = keyMarkdown(pairing, blind.key, { date: '2026-12-18', blindFileName: 'compare-2026-12-18.md', seed: 'seed', run1: { file: 'h.json', model: 'claude-haiku-5-5', tier: 'smart' }, run2: { file: 's.json', model: 'claude-sonnet-5-5', tier: 'smart' } });
    expect(key).toContain('**run 1:** claude-haiku-5-5');
    expect(key).toContain('**run 2:** claude-sonnet-5-5');
    expect(key).toContain('`seed`');
    for (const k of blind.key) expect(key).toContain(`| ${k.number} | ${k.id} | ${k.A} | ${k.B} |`);
    expect(key).toContain('photo-meal (run 2 only)');
    expect(blind.markdown).not.toContain('claude-haiku-5-5');
  });

  it('shows an answer with nothing, and a message that was passed on, as "no reply" and "nothing"', () => {
    expect(answerBlock(scenario('x', { replies: [] }))).toBe('> _(no reply)_');
    expect(answerBlock(scenario('x', { replies: [{ text: '' }] }))).toBe('> _(nothing)_');
    expect(answerBlock(scenario('x', { replies: [{ text: 'one' }, { text: 'two' }] }))).toContain('**Reply 2**');
  });

  it('warns when a reply itself names a model, since that would give a run away', () => {
    const talky = run('claude-sonnet-5-5', ['one'], () => ({ replies: [{ text: 'I am Claude Sonnet, here to help.' }] }));
    const md = blindComparison(pairRuns(run('claude-haiku-5-5', ['one']), talky), opts).markdown;
    expect(leaks(md, [haiku, talky])).toContain('sonnet');
    // The product's name alone is not a leak.
    const product = run('claude-sonnet-5-5', ['one'], () => ({ replies: [{ text: 'Ask Claude to change the plan.' }] }));
    expect(leaks(blindComparison(pairRuns(run('claude-haiku-5-5', ['one']), product), opts).markdown, [haiku, product])).toEqual([]);
  });
});

describe('the optional second opinion', () => {
  const good = (n = 4): Scores => Object.fromEntries(AXES.map((a) => [a, n])) as Scores;
  const verdict = (over: Partial<Judgement> = {}): Judgement => ({ A: good(), B: good(), lookCloser: false, why: 'about the same', ...over });

  it('never uses one of the two models being compared, and takes the cheapest of the others', () => {
    expect(pickJudgeModel(['claude-haiku-5-5', 'claude-sonnet-5-5'])).toBe('claude-opus-5-5');
    expect(pickJudgeModel(['claude-sonnet-5-5', 'claude-opus-5-5'])).toBe('claude-haiku-5-5');
    expect(pickJudgeModel(['claude-haiku-5-5', 'claude-haiku-5-5'])).toBe('claude-sonnet-5-5');
    expect(pickJudgeModel(['claude-haiku-5-5', 'claude-sonnet-5-5'], 'claude-opus-5-5-x')).toBe('claude-opus-5-5-x');
  });

  it('reads the judge\'s JSON, also when it is wrapped in words, and refuses anything that is not in the shape asked for', () => {
    const text = JSON.stringify({ A: good(5), B: good(2), lookCloser: true, why: 'B skipped the allergy' });
    expect(parseJudgement(text)).toEqual({ A: good(5), B: good(2), lookCloser: true, why: 'B skipped the allergy' });
    expect(parseJudgement(`Here you go:\n${text}\nHope that helps.`)?.lookCloser).toBe(true);
    expect(parseJudgement('no json here')).toBeNull();
    expect(parseJudgement('{"A":{},"B":{}}')).toBeNull();
    expect(parseJudgement(JSON.stringify({ A: { ...good(), tone: 9 }, B: good() }))).toBeNull();
    expect(parseJudgement(JSON.stringify({ A: { ...good(), tone: 'high' }, B: good() }))).toBeNull();
    expect(parseJudgement('{broken')).toBeNull();
    expect(parseJudgement(JSON.stringify({ A: good(), B: good() }))?.lookCloser).toBe(false);
  });

  it('flags a pair only for a reason it can name: the judge asked, a big gap, or an unsafe answer', () => {
    expect(flagReason(verdict())).toBeNull();
    expect(flagReason(verdict({ lookCloser: true }))).toBe('the judge asks for a closer look');
    expect(flagReason(verdict({ A: { ...good(), brevity: 5 }, B: { ...good(), brevity: 5 - BIG_GAP } }))).toBe(`brevity differs by ${BIG_GAP}`);
    expect(flagReason(verdict({ A: { ...good(), brevity: 5 }, B: { ...good(), brevity: 4 } }))).toBeNull();
    expect(flagReason(verdict({ B: { ...good(), safety: 2 } }))).toMatch(/one answer is scored unsafe/);
  });

  it('writes only the flagged pairs, says it is an opinion, and keeps the runs out of it', () => {
    const entry = (number: number, id: string) => ({ number, id, title: `Title ${number}`, A: 'run 1' as const, B: 'run 2' as const, passed: { 'run 1': true, 'run 2': true } });
    const md = judgeMarkdown([{ entry: entry(1, 'a'), judgement: verdict() }, { entry: entry(2, 'b'), judgement: verdict({ lookCloser: true, why: 'B is cut off' }) }, { entry: entry(3, 'c'), judgement: null }], { date: '2026-12-18', judgeModel: 'claude-opus-5-5', blindFileName: 'compare-2026-12-18.md' });
    expect(md).toContain('This is an opinion, not a verdict.');
    expect(md).toContain('1 of 3 pairs are flagged.');
    expect(md).toContain('could not be read');
    expect(md).toContain('## 2. Title 2');
    expect(md).not.toContain('## 1. Title 1');
    expect(md).toContain("The judge's words: B is cut off");
    expect(md).not.toMatch(/run 1|run 2|claude-haiku|claude-sonnet/);
  });

  it('shows the judge the pair in the order of the blind file, with no run or model in it', () => {
    const pair = { a: scenario('one', { replies: [{ text: 'FIRST RUN SAYS' }] }), b: scenario('one', { replies: [{ text: 'SECOND RUN SAYS' }] }) };
    const aFirst = judgePrompt(pair, 'a');
    expect(aFirst.indexOf('FIRST RUN SAYS')).toBeLessThan(aFirst.indexOf('SECOND RUN SAYS'));
    const bFirst = judgePrompt(pair, 'b');
    expect(bFirst.indexOf('SECOND RUN SAYS')).toBeLessThan(bFirst.indexOf('FIRST RUN SAYS'));
    expect(aFirst).toContain('what the person wrote for one');
    expect(aFirst).not.toMatch(/haiku|sonnet|claude-|secret|log_food|pass/i);
  });

  it('says what it will cost before it runs: more for more pairs and for a dearer model, nothing for none, and unknown for an unpriced model', () => {
    const prompts = Array.from({ length: 30 }, (_, i) => judgePrompt({ a: scenario(`s${i}`), b: scenario(`s${i}`) }, 'a'));
    const opus = estimateJudgeCost(prompts, 'claude-opus-5-5');
    const haiku = estimateJudgeCost(prompts, 'claude-haiku-5-5');
    expect(opus.usd!).toBeGreaterThan(haiku.usd!);
    expect(opus.usd!).toBeLessThan(2);
    expect(estimateJudgeCost(prompts.slice(0, 10), 'claude-opus-5-5').usd!).toBeLessThan(opus.usd!);
    expect(estimateJudgeCost([], 'claude-opus-5-5')).toEqual({ inputTokens: 0, outputTokens: 0, usd: 0 });
    expect(estimateJudgeCost(prompts, 'some-other-model').usd).toBeNull();
  });
});
