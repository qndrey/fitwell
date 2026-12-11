// The Anthropic provider turns the coach's own shapes into Messages API requests and back; the SDK client is a stand-in that records the request.
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { anthropicProvider } from '../src/coach/providers/anthropic';
import type { ModelRequest } from '../src/coach/types';

const request: ModelRequest = {
  system: 'You are the coach.',
  context: 'It is morning.',
  model: 'claude-sonnet-5-5',
  maxTokens: 1000,
  tools: [
    { name: 'a_tool', description: 'First.', inputSchema: { type: 'object', properties: {} }, destructive: false, openWorld: false, crossesUsers: false, needsConfirmation: false },
    { name: 'b_tool', description: 'Second.', inputSchema: { type: 'object', properties: {} }, destructive: true, openWorld: false, crossesUsers: false, needsConfirmation: true },
  ],
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'hi' }, { type: 'image', mediaType: 'image/jpeg', data: 'AAAA' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'a_tool', input: { x: 1 } }] },
    { role: 'user', content: [{ type: 'tool_result', toolUseId: 't1', text: 'ok', isError: true }] },
  ],
};

function fakeClient(response: object) {
  const sent: Record<string, unknown>[] = [];
  const client = { beta: { messages: { create: async (p: Record<string, unknown>) => (sent.push(p), response) } } } as unknown as Anthropic;
  return { client, sent };
}

const reply = {
  model: 'claude-opus-5-5',
  stop_reason: 'tool_use',
  content: [{ type: 'text', text: 'Looking.' }, { type: 'thinking', thinking: '' }, { type: 'tool_use', id: 't2', name: 'a_tool', input: { y: 2 } }],
  usage: { input_tokens: 10, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0, output_tokens: 7 },
};

describe('the Anthropic provider', () => {
  it('caches the tools and the system prompt, and puts the changing note last as an operator message', async () => {
    const { client, sent } = fakeClient(reply);
    await anthropicProvider(client).send(request);
    const p = sent[0]!;
    const tools = p.tools as { name: string; cache_control?: unknown }[];
    expect(tools.map((t) => t.name)).toEqual(['a_tool', 'b_tool']);
    expect(tools[0]!.cache_control).toBeUndefined();
    expect(tools[1]!.cache_control).toEqual({ type: 'ephemeral' });
    expect(p.system).toEqual([{ type: 'text', text: 'You are the coach.', cache_control: { type: 'ephemeral' } }]);
    const messages = p.messages as { role: string; content: unknown }[];
    expect(messages.at(-1)).toEqual({ role: 'system', content: 'It is morning.' });
    expect(messages.slice(0, 3).map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(p.output_config).toEqual({ effort: 'low' });
  });

  it('converts images, tool calls and failed tool results', async () => {
    const { client, sent } = fakeClient(reply);
    await anthropicProvider(client).send(request);
    const messages = sent[0]!.messages as { content: unknown[] }[];
    expect(messages[0]!.content[1]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
    expect(messages[1]!.content[0]).toEqual({ type: 'tool_use', id: 't1', name: 'a_tool', input: { x: 1 } });
    expect(messages[2]!.content[0]).toEqual({ type: 'tool_result', tool_use_id: 't1', content: 'ok', is_error: true });
  });

  it('asks for a one-hour cache when told to, and for refusal fallbacks only on our own key', async () => {
    const own = fakeClient(reply);
    await anthropicProvider(own.client, { cacheTtl: '1h' }).send(request);
    expect((own.sent[0]!.tools as { cache_control?: unknown }[])[1]!.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
    expect(own.sent[0]!.fallbacks).toBeUndefined();
    expect(own.sent[0]!.betas).toEqual([]);
    const ours = fakeClient(reply);
    await anthropicProvider(ours.client, { refusalFallback: true }).send(request);
    expect(ours.sent[0]!.fallbacks).toBe('default');
    expect(ours.sent[0]!.betas).toEqual(['server-side-fallback-2026-07-01']);
  });

  it('reads the answer: words and tool calls, the model that answered and the token counts', async () => {
    const { client } = fakeClient(reply);
    const r = await anthropicProvider(client).send(request);
    expect(r).toEqual({
      content: [{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 't2', name: 'a_tool', input: { y: 2 } }],
      stop: 'tool_use',
      model: 'claude-opus-5-5',
      usage: { inputTokens: 10, cachedInputTokens: 5000, cacheWriteTokens: 0, outputTokens: 7 },
    });
  });

  it('sorts API errors into what the person needs to hear', () => {
    const p = anthropicProvider(fakeClient({}).client);
    const err = (status: number, message = 'x') => Anthropic.APIError.generate(status, { error: { message } }, message, new Headers());
    expect(p.classifyError(err(401))).toBe('bad_key');
    expect(p.classifyError(err(403))).toBe('bad_key');
    expect(p.classifyError(err(400, 'Your credit balance is too low to access the Anthropic API'))).toBe('no_credit');
    expect(p.classifyError(err(400, 'something else'))).toBe('other');
    expect(p.classifyError(err(429))).toBe('rate_limited');
    expect(p.classifyError(err(529))).toBe('overloaded');
    expect(p.classifyError(err(500))).toBe('overloaded');
    expect(p.classifyError(new Error('network'))).toBe('other');
  });
});
