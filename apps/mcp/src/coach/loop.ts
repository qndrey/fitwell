// One turn of the coach: send the conversation to the model, run the tools it asks for, repeat until it answers.
// A tool that can overwrite or remove data never runs on its own: the turn stops with a confirmation (the app shows Yes/No), and
// continues in the next turn with the answer.
import { addUsage, noUsage } from './pricing';
import type { Block, CoachTool, ModelProvider, Msg, Usage } from './types';
import type { Toolbox } from './tools';

export const MAX_ROUNDS = 8;
export const MAX_TOKENS = 4096;

/** The real action in one line: the tool and its arguments. */
export function describeAction(tool: string, args: Record<string, unknown>): string {
  const shown = Object.entries(args)
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(', ');
  const line = `${tool.replace(/_/g, ' ')}${shown ? ` (${shown})` : ''}`;
  return line.length > 400 ? `${line.slice(0, 400)}…` : line;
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

export type TurnInput = { type: 'message'; content: Block[] } | { type: 'answer'; pending: PendingConfirm; yes: boolean };

export interface TurnDeps {
  provider: ModelProvider;
  toolbox: Toolbox;
  model: string;
  system: string;
  context: string;
  maxRounds?: number;
}

export type TurnResult = { history: Msg[]; usage: Usage; model: string; rounds: number } & (
  | { type: 'reply'; text: string }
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

export async function runTurn(deps: TurnDeps, history: Msg[], input: TurnInput): Promise<TurnResult> {
  const messages: Msg[] = [...history];
  let usage = noUsage();
  let model = deps.model;
  const byName = new Map(deps.toolbox.tools.map((t) => [t.name, t] as const));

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
  for (let round = 1; ; round++) {
    if (round > limit) {
      const text = 'I went around in circles on that. Say it again in a simpler way and I will take it from there.';
      messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
      return { type: 'reply', text, history: messages, usage, model, rounds: limit };
    }
    const res = await deps.provider.send({ system: deps.system, context: deps.context, messages, tools: deps.toolbox.tools, model: deps.model, maxTokens: MAX_TOKENS });
    usage = addUsage(usage, res.usage);
    model = res.model;

    if (res.stop === 'refusal') {
      const text = "I can't help with that one. If it was about your training or food, try putting it another way.";
      messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
      return { type: 'reply', text, history: messages, usage, model, rounds: round };
    }

    if (res.stop !== 'tool_use') {
      // A reply cut off by the token limit may end in half a tool call: keep only the words.
      const words: Block[] = res.content.filter((b) => b.type === 'text');
      const text = textOf(words) || (res.stop === 'max_tokens' ? 'That got long. Ask me for one part at a time.' : 'Done.');
      messages.push({ role: 'assistant', content: [{ type: 'text', text }] });
      return { type: 'reply', text, history: messages, usage, model, rounds: round };
    }

    messages.push({ role: 'assistant', content: res.content });
    const uses = res.content.filter((b): b is ToolUse => b.type === 'tool_use');
    // A name the toolbox does not offer is not held: running it only returns an error (Toolbox.run refuses it).
    const needsYes = (u: ToolUse) => (byName.get(u.name) as CoachTool | undefined)?.needsConfirmation === true;
    const confirmUse = uses.find(needsYes);
    // The others run now, together; the one change that needs a yes waits.
    const ran = await Promise.all(uses.filter((u) => u !== confirmUse && !needsYes(u)).map(runOne));
    if (confirmUse) {
      const summary = textOf(res.content);
      const action = describeAction(confirmUse.name, confirmUse.input);
      return { type: 'confirm', text: summary, action, pending: { toolUseId: confirmUse.id, tool: confirmUse.name, args: confirmUse.input, summary, action, results: ran }, history: messages, usage, model, rounds: round };
    }
    messages.push({ role: 'user', content: uses.map((u) => ran.find((r) => r.toolUseId === u.id)!) });
  }
}
