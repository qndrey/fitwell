// The Telegram Mini App (T7): the page (/app/view) and the person's own Fitwell data for it (/app/mcp), authenticated by what Telegram signed.
import { createMcpHandler } from '@modelcontextprotocol/server';
import { findIdentity } from '../data/channels';
import { findUser, type User } from '../data/users';
import { createServer, type ServerDeps } from '../server';
import miniappHtml from '../ui/generated/miniapp';
import { MINI_APP_TOOLS } from './views';
import { verifyInitData } from './telegramAuth';

export interface AppDeps {
  db: D1Database;
  /** TELEGRAM_BOT_TOKEN: signs what Telegram opens a Mini App with, so it also checks it. */
  botToken: string;
  /** The server's ordinary dependencies for this person (Open Food Facts, the database, the public address). */
  serverDeps(user: User): ServerDeps;
}

/**
 * The page is only our own bundle and a script from Telegram, and the view it embeds can reach nothing but this origin: no other address, no
 * form, no base tag. The view is a sandboxed frame whose scripts and styles are inline, like in Claude.
 */
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; script-src 'unsafe-inline' https://telegram.org; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'self'; frame-src about: data: blob:; base-uri 'none'; form-action 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

export async function handleApp(request: Request, deps: AppDeps): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === '/app/view') {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: { allow: 'GET' } });
    return new Response(miniappHtml, { headers: PAGE_HEADERS });
  }
  if (url.pathname !== '/app/mcp') return new Response('Not found', { status: 404 });

  const auth = request.headers.get('Authorization') ?? '';
  const tma = auth.startsWith('tma ') ? await verifyInitData(auth.slice(4), deps.botToken) : null;
  if (!tma) return new Response('Unauthorized', { status: 401 });
  // Signed by Telegram says which Telegram account it is; it is a Fitwell person only once that account has been connected to one.
  const identity = await findIdentity(deps.db, 'telegram', tma.id);
  const user = identity ? await findUser(deps.db, identity.userId) : null;
  if (!user) return new Response('This Telegram account is not connected to Fitwell.', { status: 403 });

  const handler = createMcpHandler(() => createServer({ ...deps.serverDeps(user), onlyTools: MINI_APP_TOOLS }), { onerror: (e) => console.error('app mcp', e.message) });
  return handler.fetch(request);
}
