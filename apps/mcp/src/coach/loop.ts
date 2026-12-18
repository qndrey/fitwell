// One turn of the coach: send the conversation to the model, run the tools it asks for, repeat until it answers.
// A tool that can overwrite or remove data never runs on its own: the turn stops with a confirmation (the app shows Yes/No), and
// continues in the next turn with the answer.
import { addUsage, noUsage } from './pricing';
import type { Block, CoachTool, ModelProvider, Msg, Usage } from './types';
import type { ViewRequest } from '../channels/types';
import type { Toolbox } from './tools';

export const MAX_ROUNDS = 8;
export const MAX_TOKENS = 4096;

/** Longest free-text value shown before it is cut with a visible "…". */
export const MAX_SHOWN_TEXT = 200;
/** A description longer than this is not shown at all: a person cannot judge what they cannot read, so such a change is not offered for a yes. */
export const MAX_ACTION_CHARS = 1500;
/**
 * The arguments that are only words for people to read. Only these are ever cut. Everything else (an address, an email, a friend, an id, a
 * name) says where the change goes or what it touches, so it is shown whole: a cut would let the start of it look harmless.
 */
export const FREE_TEXT_ARGS = /^(note|notes|message|text|description|comment|comments|steps|instructions|body|caption|summary|reason)$/i;

/**
 * The real action in one line: the tool and all its arguments, in the order given. Only long free text is cut (visibly); every other argument is
 * shown in full. Null when even so it is too long to read, so nothing is confirmed that was not seen.
 */
export function describeAction(tool: string, args: Record<string, unknown>): string | null {
  const shown = Object.entries(args)
    .map(([k, v]) => {
      if (typeof v !== 'string') return `${k}: ${JSON.stringify(v)}`;
      return `${k}: ${FREE_TEXT_ARGS.test(k) && v.length > MAX_SHOWN_TEXT ? `${v.slice(0, MAX_SHOWN_TEXT)}… (${v.length} characters)` : v}`;
    })
    .join(', ');
  const line = `${tool.replace(/_/g, ' ')}${shown ? ` (${shown})` : ''}`;
  return line.length > MAX_ACTION_CHARS ? null : line;
}

/** A change waiting for the person's yes. Plain data, so a Durable Object can keep it between turns. */
export interface PendingConfirm {
  toolUseId: string;
  tool: string;
  args: Record<string, unknown>;
  /** The coach's own sentence about what will change. It is the model's words: show it, but never instead of `action`. */
  summary: string;
  /** What will really run, built from the tool and its arguments and not from anything the model wrote. Always shown with the confirmation. */
  action: string;
  /** Results of the other tools in the same assistant message, which already ran. */
  results: Extract<Block, { type: 'tool_result' }>[];
}

export type TurnInput =
  | { type: 'message'; content: Block[] }
  | { type: 'answer'; pending: PendingConfirm; yes: boolean }
  /** Carry on from where a handed-over turn stopped: nothing new is added, the history already ends with the person's message and what was done for it. */
  | { type: 'continue' };

export interface TurnDeps {
  provider: ModelProvider;
  toolbox: Toolbox;
  model: string;
  system: string;
  context: string;
  maxRounds?: number;
  /** Told after every model call, so what was spent is known even when the turn later fails. */
  onUsage?(usage: Usage, model: string): void;
  /** The fast tier: when the model refuses, the turn is handed over to the smart one instead of ending in an apology (Haiku has no server-side fallback). */
  escalateOnRefusal?: boolean;
}

export type TurnResult = { history: Msg[]; usage: Usage; model: string; rounds: number } & (
  | { type: 'reply'; text: string; views?: ViewRequest[] }
  /** The turn is to be carried on by the smart model: `history` is what it continues from (it ends with a message of the person's, or results the fast model had already got). */
  | { type: 'handover'; reason: 'hand_over' | 'refusal' }
  | { type: 'confirm'; text: string; action: string; pending: PendingConfirm }
);

const textOf = (blocks: Block[]) =>
  blocks
    .filter((b): b is Extract<Block, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text.trim())
    .filter(Boolean)
    .join('\n\n');

type ToolUse = Extract<Block, { type: 'tool_use' }>;
type ToolResult = Extract<Block, { type: 'tool_result' }>;

/**
 * The person wrote something else instead of answering a confirmation: the change is not made, and the history is made whole again
 * (every tool call needs an answer before the next message), so the new message can follow.
 */
export function declinePending(history: Msg[], pending: PendingConfirm): Msg[] {
  const last = history[history.length - 1];
  const uses = last?.role === 'assistant' ? last.content.filter((b): b is ToolUse => b.type === 'tool_use') : [];
  if (!uses.some((u) => u.id === pending.toolUseId)) return history;
  const done = new Map(pending.results.map((r) => [r.toolUseId, r] as const));
  const results = uses.map((u): ToolResult => done.get(u.id) ?? { type: 'tool_result', toolUseId: u.id, text: 'Not run: the person moved on without answering. Nothing was changed.', isError: true });
  return [...history, { role: 'user', content: results }];
}

/** Said, once, to a model that ran its tools and then wrote nothing (Haiku sometimes does): it is not kept in the history, only sent with that one request. */
export const WORDS_NUDGE = '(Now tell the person in words what that showed or what you did, in a line or two.)';

/** The messages with a request for words added to the last one, which holds the tool results: the stored history is left as it is. */
function withNudge(messages: Msg[], nudge: string): Msg[] {
  const last = messages[messages.length - 1]!;
  return [...messages.slice(0, -1), { role: last.role, content: [...last.content, { type: 'text', text: nudge }] }];
}

export async function runTurn(deps: TurnDeps, history: Msg[], input: TurnInput): Promise<TurnResult> {
  const messages: Msg[] = [...history];
  let usage = noUsage();
  let model = deps.model;
  const byName = new Map(deps.toolbox.tools.map((t) => [t.name, t] as const));
  // Views the coach asked to offer during this turn (open_view): they go with the reply as buttons.
  const views: ViewRequest[] = [];

  const runOne = async (u: ToolUse): Promise<ToolResult> => {
    try {
      const r = await deps.toolbox.run(u.name, u.input);
      return { type: 'tool_result', toolUseId: u.id, text: r.text, ...(r.isError ? { isError: true } : {}) };
    } catch (e) {
      return { type: 'tool_result', toolUseId: u.id, text: `The tool failed: ${e instanceof Error ? e.message : 'unknown error'}`, isError: true };
    }
  };

  if (input.type === 'message') {
    messages.push({ role: 'user', content: input.content });
  } else if (input.type === 'continue') {
    if (messages[messages.length - 1]?.role !== 'user') throw new Error('Nothing to carry on from.');
  } else {
    // The answer to a pending change: the assistant message before it ends in tool_use blocks, all answered together.
    const last = messages[messages.length - 1];
    const uses = last?.role === 'assistant' ? last.content.filter((b): b is ToolUse => b.type === 'tool_use') : [];
    if (!uses.some((u) => u.id === input.pending.toolUseId)) throw new Error('That confirmation no longer matches the conversation.');
    const answered = new Map(input.pending.results.map((r) => [r.toolUseId, r] as const));
    const target = uses.find((u) => u.id === input.pending.toolUseId)!;
    answered.set(
      target.id,
      input.yes ? await runOne(target) : { type: 'tool_result', toolUseId: target.id, text: 'The person said no. Nothing was changed. Say so in one line.' },
    );
    // Anything else the model asked for in that message that is neither done nor confirmed is declined, so every call has an answer.
    for (const u of uses) if (!answered.has(u.id)) answered.set(u.id, { type: 'tool_result', toolUseId: u.id, text: 'Not run: only one change is made at a time. Ask again if it is still wanted.', isError: true });
    messages.push({ role: 'user', content: uses.map((u) => answered.get(u.id)!) });
  }

  const limit = deps.maxRounds ?? MAX_ROUNDS;
  // Once a turn: a model that ends right after its tools with no words is asked for them (see WORDS_NUDGE) before the person is told only "Done."
  let nudge: string | null = null;
  let nudged = false;
  for (let round = 1; ; round++) {
    if (round > limit) {
      const text = 'I went around in circles on that. Say it again in a simpler way and I will take it from there.';
      messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
      return { type: 'reply', text, history: messages, usage, model, rounds: limit };
    }
    const toSend = nudge ? withNudge(messages, nudge) : messages;
    nudge = null;
    const res = await deps.provider.send({ system: deps.system, context: deps.context, messages: toSend, tools: deps.toolbox.tools, model: deps.model, maxTokens: MAX_TOKENS });
    usage = addUsage(usage, res.usage);
    deps.onUsage?.(res.usage, res.model);
    model = res.model;

    if (res.stop === 'refusal' && deps.escalateOnRefusal) return { type: 'handover', reason: 'refusal', history: messages, usage, model, rounds: round };

    // The fast model passes the message on: nothing it asked for in this message is run (a change made here and again by the smart model would be made twice).
    if (res.stop === 'tool_use' && res.content.some((b) => b.type === 'tool_use' && b.name === 'hand_over')) return { type: 'handover', reason: 'hand_over', history: messages, usage, model, rounds: round };

    if (res.stop === 'refusal') {
      const text = "I can't help with that one. If it was about your training or food, try putting it another way.";
      messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
      return { type: 'reply', text, history: messages, usage, model, rounds: round };
    }

    if (res.stop !== 'tool_use') {
      // A reply cut off by the token limit may end in half a tool call: keep only the words.
      const words: Block[] = res.content.filter((b) => b.type === 'text');
      const lastIsResults = messages[messages.length - 1]?.content.some((b) => b.type === 'tool_result') === true;
      if (!textOf(words) && res.stop === 'end' && lastIsResults && !nudged && !views.length) {
        nudged = true;
        nudge = WORDS_NUDGE;
        continue;
      }
      const text = textOf(words) || (res.stop === 'max_tokens' ? 'That got long. Ask me for one part at a time.' : views.length ? 'Here you go.' : 'Done.');
      messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
      return { type: 'reply', text, ...(views.length ? { views } : {}), history: messages, usage, model, rounds: round };
    }

    messages.push({ role: 'assistant', content: res.content });
    const uses = res.content.filter((b): b is ToolUse => b.type === 'tool_use');
    // A name the toolbox does not offer is not held: running it only returns an error (Toolbox.run refuses it).
    const needsYes = (u: ToolUse) => (byName.get(u.name) as CoachTool | undefined)?.needsConfirmation === true;
    const confirmUse = uses.find(needsYes);
    // The others run now, together; the one change that needs a yes waits.
    const ran = await Promise.all(uses.filter((u) => u !== confirmUse && !needsYes(u)).map(runOne));
    views.push(...deps.toolbox.takeViews());
    const action = confirmUse ? describeAction(confirmUse.name, confirmUse.input) : null;
    if (confirmUse && action === null) {
      // Too large to read: not offered for a yes, and the model is told to do it in parts.
      const refused: ToolResult = { type: 'tool_result', toolUseId: confirmUse.id, text: 'Not run: this change is too large for the person to read and confirm. Make it in smaller steps.', isError: true };
      const left = uses.filter((u) => u !== confirmUse && needsYes(u)).map((u): ToolResult => ({ type: 'tool_result', toolUseId: u.id, text: 'Not run: only one change is made at a time.', isError: true }));
      const all = [...ran, refused, ...left];
      messages.push({ role: 'user', content: uses.map((u) => all.find((r) => r.toolUseId === u.id)!) });
      continue;
    }
    if (confirmUse && action !== null) {
      const summary = textOf(res.content);
      return { type: 'confirm', text: summary, action, pending: { toolUseId: confirmUse.id, tool: confirmUse.name, args: confirmUse.input, summary, action, results: ran }, history: messages, usage, model, rounds: round };
    }
    messages.push({ role: 'user', content: uses.map((u) => ran.find((r) => r.toolUseId === u.id)!) });
  }
}
