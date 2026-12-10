// The coach's tools are the MCP server's own: an MCP client connected in-process to createServer(...) for the signed-in person, the way
// tests/support/mcp.ts does it. Tool rules, roles (withRoles), allergy checks and the setup guide all come along unchanged.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createServer, type ServerDeps } from '../server';
import type { CoachTool } from './types';

/** Left out of chat: removing an account is for Claude or the support email (decision 4 in the plan), and the chat is already connected. */
export const CHAT_EXCLUDED = new Set(['delete_my_account', 'connect_chat_app']);

/**
 * Tools that act on, share with or answer for another person. destructiveHint alone does not cover them (accepting a friend or
 * sending an item is not an overwrite), and a prompt-injected message must not be able to do them without a yes.
 */
export const CROSSES_USERS = /^(accept_|decline_|assign_|invite_|offer_|send_|request_|cancel_|leave_|remove_friend$|end_coaching$|propose_targets$|answer_coach_targets$|create_challenge$|set_sharing$|set_coaching_sharing$|set_household_portion$|use_household_plan$)/;

/**
 * Open-world tools that only read from one fixed host (Open Food Facts) and so do not need a yes. Any other tool that reaches outside Fitwell
 * asks, read-only or not: import_recipe opens whatever address it is given, and under a prompt injection that address could carry data out.
 */
export const FIXED_HOST_READS = new Set(['search_foods', 'lookup_barcode']);

/** A tool result is cut here: a view's JSON can be large, and everything the coach reads is paid for again on every later round. */
export const MAX_RESULT_CHARS = 40_000;

export interface Toolbox {
  tools: CoachTool[];
  run(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }>;
  close(): Promise<void>;
}

interface ListedTool {
  name: string;
  description?: string;
  inputSchema: unknown;
  annotations?: { destructiveHint?: boolean; openWorldHint?: boolean; readOnlyHint?: boolean };
  _meta?: Record<string, unknown>;
}

/** Tools that only a view's own page calls (visibility ['app']): the coach has no view to call them from. */
function appOnly(t: ListedTool): boolean {
  const ui = t._meta?.ui as { visibility?: unknown } | undefined;
  return Array.isArray(ui?.visibility) && ui.visibility.length > 0 && !ui.visibility.includes('model');
}

export async function toolboxFor(deps: ServerDeps): Promise<Toolbox> {
  const handler = createMcpHandler(() => createServer(deps));
  const client = new Client({ name: 'fitwell-coach', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://coach.internal/mcp'), { fetch: (input, init) => handler.fetch(new Request(input, init)) }));
  const listed = (await client.listTools()).tools as ListedTool[];
  // Sorted by name: the model's cached prefix starts with this list, so it must come out identical every time.
  const tools: CoachTool[] = listed
    .filter((t) => !CHAT_EXCLUDED.has(t.name) && !appOnly(t))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((t) => {
      const destructive = t.annotations?.destructiveHint === true;
      const openWorld = t.annotations?.openWorldHint === true && !FIXED_HOST_READS.has(t.name);
      const crossesUsers = CROSSES_USERS.test(t.name);
      return { name: t.name, description: t.description ?? '', inputSchema: t.inputSchema as Record<string, unknown>, destructive, openWorld, crossesUsers, needsConfirmation: destructive || openWorld || crossesUsers };
    });
  const allowed = new Set(tools.map((t) => t.name));
  return {
    tools,
    async run(name, args) {
      if (!allowed.has(name)) return { text: `There is no tool called ${name}.`, isError: true };
      const res = await client.callTool({ name, arguments: args });
      let text = ((res.content ?? []) as { type: string; text?: string }[]).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
      if (text.length > MAX_RESULT_CHARS) text = `${text.slice(0, MAX_RESULT_CHARS)}\n[Cut: the result was longer than the coach can read. Ask for a narrower range.]`;
      return { text, isError: res.isError === true };
    },
    async close() {
      await client.close();
    },
  };
}
