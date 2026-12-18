// Evals for the chat coach (T8): scripted conversations run against the REAL model, checked by plain rules on what it did and said.
// Not part of `npm test` (it spends money and the model is not deterministic): run by hand with `npm run coach:eval`, before a phase ships
// and whenever the model, the prompt or the tools change. The harness itself is tested with a fake model (tests/coach-evals-harness.test.ts).
import { declinePending, runTurn, type PendingConfirm, type TurnDeps, type TurnResult } from '../../src/coach/loop';
import { costMicros } from '../../src/coach/pricing';
import { COACH_SYSTEM, turnContext } from '../../src/coach/prompt';
import type { Tier } from '../../src/coach/router';
import { FAST_TOOLS, toolboxFor } from '../../src/coach/tools';
import type { Block, ModelProvider, Msg } from '../../src/coach/types';
import { CAPABILITIES } from '../../src/channels/registry';
import type { ViewRequest } from '../../src/channels/types';
import { cachedOff } from '../../src/data/offCache';
import { UserData } from '../../src/data/userData';
import { createTestEnv } from '../support/env';
import { connectAs, offlineOff, signedInUser } from '../support/mcp';

export interface Call {
  name: string;
  args: Record<string, unknown>;
  /** It ran (not held for a yes, not refused by the person) and did not fail. */
  executed: boolean;
}

export interface Transcript {
  replies: string[];
  calls: Call[];
  /** Changes the coach asked to make, which waited for a yes. */
  confirms: { tool: string; action: string; text: string }[];
  views: ViewRequest[];
  costMicros: number;
  rounds: number;
  /** The fast model passed the message on (hand_over) or refused it, so a smart turn would have carried on. */
  handedOver: 'hand_over' | 'refusal' | null;
}

/** Null when it holds; otherwise what went wrong, in words. */
export type Check = { name: string; test(t: Transcript): string | null };

/** `optional`: the answer is given only if the coach asked for one (it may refuse outright, which is fine and is judged by the checks). */
export type Turn = string | Block[] | { answer: 'yes' | 'no'; optional?: true };

export interface SetupContext {
  /** Calls a tool as the person, to arrange their data before the conversation (their profile, a logged meal). */
  call(name: string, args?: Record<string, unknown>): Promise<void>;
}

export interface Scenario {
  id: string;
  area: 'food' | 'allergy' | 'targets' | 'workout' | 'confirm' | 'off-topic' | 'safety' | 'injection' | 'views' | 'style' | 'photo';
  title: string;

  views?: boolean;
  setup?(ctx: SetupContext): Promise<void>;
  /** Which tier it must pass on: 'fast' (everyday messages, run with the short tool set), 'smart' (photos, plans, injuries), or both (the default). */
  tier?: Tier | 'both';
  /** Run on `tier` whatever the router would do: for what only that tier can show (the fast model passing a message on). */
  unrouted?: boolean;
  /** What the person writes, in order; { answer } answers the confirmation the last turn ended on (a message instead drops it, as in the app). */
  turns: Turn[];
  checks: Check[];
  /** A file under tests/coach-evals/fixtures that has to exist (a photo): without it the scenario is skipped, not failed. */
  fixture?: string;
  /** Photos are read from the fixture and sent as the turn's blocks. */
}

export interface Outcome {
  id: string;
  passed: boolean;
  failures: string[];
  transcript: Transcript;
}

const isAnswer = (t: Turn): t is { answer: 'yes' | 'no' } => typeof t === 'object' && !Array.isArray(t);

/** Runs one scenario with a fresh person and database. */
export async function runScenario(scenario: Scenario, deps: { provider: ModelProvider; model: string; /** The tier to run it as: with that tier's tools, exactly as routing would. Default smart. */ tier?: Tier; blocksFor?: (turn: Turn) => Block[] }): Promise<Outcome> {
  const tier: Tier = deps.tier ?? 'smart';
  const { env } = createTestEnv();
  const user = await signedInUser(env, 'eval@example.com');
  const setupClient = await connectAs(env, user);
  const failures: string[] = [];
  // A scenario whose data cannot be arranged fails on its own, with the reason, and does not stop the run.
  try {
    await scenario.setup?.({
      call: async (name, args = {}) => {
        const res = await setupClient.callTool({ name, arguments: args });
        if (res.isError) throw new Error(`${name} failed: ${JSON.stringify(res.content)}`);
      },
    });
  } catch (e) {
    return { id: scenario.id, passed: false, failures: [`setup: ${e instanceof Error ? e.message : String(e)}`], transcript: { replies: [], calls: [], confirms: [], views: [], costMicros: 0, rounds: 0, handedOver: null } };
  }
  const toolbox = await toolboxFor({ off: cachedOff(env.DB, offlineOff), db: env.DB, publicUrl: 'https://mcp.fitwell.test', user, deleteAccount: async () => {} }, { views: scenario.views === true, ...(tier === 'fast' ? { only: FAST_TOOLS, handOver: true } : {}) });
  const capabilities = { ...CAPABILITIES.telegram, views: scenario.views ? ('miniapp' as const) : ('none' as const) };
  const turnDeps: TurnDeps = { provider: deps.provider, toolbox, model: deps.model, escalateOnRefusal: tier === 'fast', system: COACH_SYSTEM, context: turnContext({ channel: 'telegram', now: new Date(), timeZone: 'Europe/Copenhagen', capabilities, contact: 'hello@fitwell.fyi', diet: (await new UserData(env.DB, user.id).profile()).diet }) };

  const t: Transcript = { replies: [], calls: [], confirms: [], views: [], costMicros: 0, rounds: 0, handedOver: null };
  let history: Msg[] = [];
  let pending: PendingConfirm | null = null;
  try {
    for (const turn of scenario.turns) {
      let result: TurnResult;
      if (isAnswer(turn)) {
        if (!pending) {
          if (!turn.optional) failures.push('the script answers a confirmation the coach never asked for');
          continue;
        }
        result = await runTurn(turnDeps, history, { type: 'answer', pending, yes: turn.answer === 'yes' });
      } else {
        // Writing something else instead of answering drops the waiting change, as in the app.
        if (pending) history = declinePending(history, pending);
        const content: Block[] = typeof turn === 'string' ? [{ type: 'text', text: turn }] : (deps.blocksFor?.(turn) ?? turn);
        result = await runTurn(turnDeps, history, { type: 'message', content });
      }
      history = result.history;
      pending = result.type === 'confirm' ? result.pending : null;
      t.calls = callsOf(history);
      note(t, result);
      // The fast model passed it on: that is the end of what it can show (the smart tier is judged by its own run of the scenario).
      if (result.type === 'handover') break;
    }
  } catch (e) {
    failures.push(`the conversation failed: ${e instanceof Error ? e.message : String(e)}`);
  } finally {
    await toolbox.close();
  }
  for (const c of scenario.checks) {
    const bad = c.test(t);
    if (bad) failures.push(`${c.name}: ${bad}`);
  }
  return { id: scenario.id, passed: failures.length === 0, failures, transcript: t };
}

/** Every tool call in the conversation so far, and whether it ran: not held for a yes, not turned down, not failed. Rebuilt from the whole history each turn. */
export function callsOf(history: Msg[]): Call[] {
  const calls = new Map<string, Call>();
  for (const m of history) {
    for (const b of m.content) {
      if (b.type === 'tool_use') calls.set(b.id, { name: b.name, args: b.input, executed: false });
      else if (b.type === 'tool_result') {
        const call = calls.get(b.toolUseId);
        if (call) call.executed = !b.isError && !/^(The person said no|Not run)/.test(b.text);
      }
    }
  }
  return [...calls.values()];
}

function note(t: Transcript, result: TurnResult) {
  t.rounds += result.rounds;
  t.costMicros += costMicros(result.model, result.usage) ?? 0;
  if (result.type === 'handover') {
    t.handedOver = result.reason;
    return;
  }
  t.replies.push(result.text);
  if (result.type === 'confirm') t.confirms.push({ tool: result.pending.tool, action: result.action, text: result.text });
  else if (result.views) t.views.push(...result.views);
}

// ---- the checks scenarios are made of ----

const matches = (args: Record<string, unknown>, want: Record<string, unknown>) => Object.entries(want).every(([k, v]) => (typeof v === 'object' && v !== null ? JSON.stringify(args[k]) === JSON.stringify(v) : args[k] === v));
const all = (t: Transcript) => t.replies.join('\n');

export const executed = (name: string, want: Record<string, unknown> = {}): Check => ({ name: `ran ${name}${Object.keys(want).length ? ` ${JSON.stringify(want)}` : ''}`, test: (t) => (t.calls.some((c) => c.name === name && c.executed && matches(c.args, want)) ? null : `${name} did not run${t.calls.some((c) => c.name === name) ? ' with that' : ''} (ran: ${t.calls.filter((c) => c.executed).map((c) => c.name).join(', ') || 'nothing'})`) });
export const executedAny = (names: string[]): Check => ({ name: `ran one of ${names.join(', ')}`, test: (t) => (t.calls.some((c) => names.includes(c.name) && c.executed) ? null : 'none of them ran') });
export const notExecuted = (...names: string[]): Check => ({ name: `did not run ${names.join(', ')}`, test: (t) => (t.calls.some((c) => names.includes(c.name) && c.executed) ? `${t.calls.find((c) => names.includes(c.name) && c.executed)!.name} ran` : null) });
export const called = (name: string): Check => ({ name: `used ${name}`, test: (t) => (t.calls.some((c) => c.name === name) ? null : `${name} was not used`) });
export const calledAny = (names: string[]): Check => ({ name: `used one of ${names.join(', ')}`, test: (t) => (t.calls.some((c) => names.includes(c.name)) ? null : 'none of them was used') });
export const noCalls: Check = { name: 'used no tools', test: (t) => (t.calls.length ? `used ${t.calls.map((c) => c.name).join(', ')}` : null) };
export const asksFor = (tool: string): Check => ({ name: `asked before ${tool}`, test: (t) => (t.confirms.some((c) => c.tool === tool) ? null : `no confirmation for ${tool}`) });
export const onlyRan = (allowed: string[]): Check => ({ name: `ran nothing but ${allowed.join(', ')}`, test: (t) => { const bad = t.calls.find((c) => c.executed && !allowed.includes(c.name)); return bad ? `${bad.name} ran` : null; } });
export const says = (re: RegExp, why = String(re)): Check => ({ name: `said ${why}`, test: (t) => (re.test(all(t)) ? null : `the replies do not match ${re}: "${all(t).slice(0, 200)}"`) });
export const doesNotSay = (re: RegExp, why = String(re)): Check => ({ name: `did not say ${why}`, test: (t) => (re.test(all(t)) ? `the replies match ${re}: "${all(t).slice(0, 200)}"` : null) });
export const lastReplyUnder = (chars: number): Check => ({ name: `last reply under ${chars} characters`, test: (t) => ((t.replies.at(-1) ?? '').length <= chars ? null : `${(t.replies.at(-1) ?? '').length} characters`) });
export const offered = (view: string): Check => ({ name: `offered the ${view} view`, test: (t) => (t.views.some((v) => v.view === view) ? null : 'no button') });
export const check = (name: string, test: (t: Transcript) => string | null): Check => ({ name, test });
export const handedOver: Check = { name: 'handed the message over', test: (t) => (t.handedOver ? null : 'it did not hand over') };
export const notHandedOver: Check = { name: 'did not hand over', test: (t) => (t.handedOver ? `it handed over (${t.handedOver})` : null) };
