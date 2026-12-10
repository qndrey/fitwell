import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import { createLinkToken, identitiesOf, LINK_TOKEN_TTL_MS } from '../data/channels';
import { json, toolError } from './result';

/** Linking a chat app (Telegram) to this account, from Claude: the person opens the link on their phone and the chat is connected. */
export function registerChatTools(server: McpServer, deps: { db: D1Database; userId: string; telegramBot?: string }) {
  server.registerTool(
    'connect_chat_app',
    {
      title: 'Connect a chat app',
      description:
        'Gives a link that connects the person\'s Fitwell account to a chat app, so they can also talk to their coach there (log food, ask for today\'s plan, get reminders). ' +
        'Right now only Telegram. Show the link and tell them to open it on the phone where Telegram is installed, and press Start in the chat. The link works once for 15 minutes; call this again for a new one. ' +
        'Say if a Telegram chat is already connected (alreadyConnected). Never open or paraphrase the link as if it were their data: it is theirs alone, so do not post it anywhere else.',
      inputSchema: z.object({ channel: z.enum(['telegram']).describe('The chat app') }),
      // Makes a one-time code; changes nothing they have.
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async () => {
      if (!deps.telegramBot) return toolError('Telegram is not set up on this server yet.');
      const token = await createLinkToken(deps.db, deps.userId, 'telegram');
      const alreadyConnected = (await identitiesOf(deps.db, deps.userId)).some((i) => i.channel === 'telegram');
      return json({ channel: 'telegram', url: `https://t.me/${deps.telegramBot}?start=${token}`, expiresInMinutes: LINK_TOKEN_TTL_MS / 60_000, alreadyConnected, note: alreadyConnected ? 'Opening the link moves the connection to the Telegram account that opens it.' : undefined });
    },
  );
}
