// The coach's own, provider-neutral shapes. History is stored in this form; each ModelProvider converts it to its API's messages
// (src/coach/providers). Nothing here knows about Anthropic, OpenAI or any chat app.

export type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'; data: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; toolUseId: string; text: string; isError?: boolean };

export interface Msg {
  role: 'user' | 'assistant';
  content: Block[];
}

/** One tool the model may call: an MCP tool as the model sees it. */
export interface CoachTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** The tool can overwrite or remove data. */
  destructive: boolean;
  /** The tool reaches outside Fitwell (an email to someone else, a web page). */
  openWorld: boolean;
  /** The tool acts on, shares with or answers for another person (friends, household, challenges, coaching, transfers). */
  crossesUsers: boolean;
  /** Any of the three above: the tool only runs after the person says yes (see runTurn). */
  needsConfirmation: boolean;
}

export interface ModelRequest {
  /** Fixed for every person and turn, so it can be cached. */
  system: string;
  /** What changes between turns (the local time, the app in use). Sent after the cached part, never inside it. */
  context: string;
  messages: Msg[];
  /** In a fixed order (see coachToolsFor), so the cached prefix stays the same. */
  tools: CoachTool[];
  model: string;
  maxTokens: number;
}

export type StopKind = 'end' | 'tool_use' | 'max_tokens' | 'refusal';

export interface Usage {
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

export interface ModelResponse {
  /** Text and tool_use blocks only. */
  content: Block[];
  stop: StopKind;
  usage: Usage;
  /** The model that answered (a fallback model, when the first one declined). */
  model: string;
}

/** What went wrong with a model call, in words every provider maps to (the replies to the person depend on it). */
export type ModelErrorKind = 'bad_key' | 'no_credit' | 'rate_limited' | 'overloaded' | 'other';

export interface ModelProvider {
  send(request: ModelRequest): Promise<ModelResponse>;
  classifyError(error: unknown): ModelErrorKind;
}
