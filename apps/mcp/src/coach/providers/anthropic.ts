// The Anthropic Messages API as a ModelProvider. Our own key and, later, a person's own key (T9a) both go through here.
import Anthropic from '@anthropic-ai/sdk';
import type { BetaContentBlockParam, BetaMessageParam, BetaTool, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { Block, ModelErrorKind, ModelProvider, ModelRequest, ModelResponse, Msg, StopKind } from '../types';

export interface AnthropicOptions {
  /** A one-hour cache for people on their own key, whose traffic is too thin to keep the default five minutes warm. */
  cacheTtl?: '5m' | '1h';
  /** Server-side fallback when the model declines: only on our own key, where the models are known (see the plan, T1). */
  refusalFallback?: boolean;
}

const BETAS = ['server-side-fallback-2026-07-01'];

export function anthropicProvider(client: Anthropic, options: AnthropicOptions = {}): ModelProvider {
  const cache = { type: 'ephemeral' as const, ...(options.cacheTtl === '1h' ? { ttl: '1h' as const } : {}) };
  return {
    async send(req: ModelRequest): Promise<ModelResponse> {
      const tools = req.tools.map(
        (t, i): BetaTool => ({
          name: t.name,
          description: t.description,
          input_schema: t.inputSchema as BetaTool['input_schema'],
          // One breakpoint on the last tool caches all of them; the system prompt after it gets its own.
          ...(i === req.tools.length - 1 ? { cache_control: cache } : {}),
        }),
      );
      const messages: BetaMessageParam[] = req.messages.map(toParam);
      // The changing note goes last, as an operator message after the cached history, so it never breaks the cached prefix.
      if (req.context) messages.push({ role: 'system', content: req.context });
      const response = await client.beta.messages.create({
        model: req.model,
        max_tokens: req.maxTokens,
        betas: options.refusalFallback ? BETAS : [],
        ...(options.refusalFallback ? { fallbacks: 'default' } : {}),
        // Adaptive thinking is on by default for this model; effort is the only control, and chat wants it low.
        output_config: { effort: 'low' },
        system: [{ type: 'text', text: req.system, cache_control: cache }],
        tools,
        messages,
      });
      const content: Block[] = [];
      for (const b of response.content) {
        if (b.type === 'text') content.push({ type: 'text', text: b.text });
        else if (b.type === 'tool_use') content.push({ type: 'tool_use', id: b.id, name: b.name, input: (b.input ?? {}) as Record<string, unknown> });
      }
      return {
        content,
        stop: stopKind(response.stop_reason),
        model: response.model,
        usage: {
          inputTokens: response.usage.input_tokens,
          cachedInputTokens: response.usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
          outputTokens: response.usage.output_tokens,
        },
      };
    },

    classifyError(e: unknown): ModelErrorKind {
      if (!(e instanceof Anthropic.APIError)) return 'other';
      if (e.status === 401 || e.status === 403) return 'bad_key';
      if (e.status === 400 && /credit balance/i.test(e.message)) return 'no_credit';
      if (e.status === 402) return 'no_credit';
      if (e.status === 429) return 'rate_limited';
      if (e.status === 529 || (e.status !== undefined && e.status >= 500)) return 'overloaded';
      return 'other';
    },
  };
}

function stopKind(reason: string | null): StopKind {
  if (reason === 'tool_use') return 'tool_use';
  if (reason === 'max_tokens') return 'max_tokens';
  if (reason === 'refusal') return 'refusal';
  return 'end';
}

function toParam(m: Msg): BetaMessageParam {
  return { role: m.role, content: m.content.map(toBlock) };
}

function toBlock(b: Block): BetaContentBlockParam {
  switch (b.type) {
    case 'text':
      return { type: 'text', text: b.text };
    case 'image':
      return { type: 'image', source: { type: 'base64', media_type: b.mediaType, data: b.data } };
    case 'tool_use':
      return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
    case 'tool_result':
      return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.text, ...(b.isError ? { is_error: true } : {}) } satisfies BetaToolResultBlockParam;
  }
}
