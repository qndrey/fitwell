import { OAuthProvider, type OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { handleAuthorize, parseReviewLogin, SCOPE } from './auth/login';
import { mailerFor } from './auth/mailer';
import { page, privacyBody, supportBody, termsBody } from './auth/pages';
import { handleRequestAccess } from './auth/requestAccess';
import { runChallenges } from './digests/challenges';
import { costReport } from './data/channels';
import { chatDelivery } from './digests/chat';
import { runDigests } from './digests/run';
import { handleUnsubscribe } from './digests/unsubscribe';
import { ICONS } from './icons';
import { handleImport } from './import/routes';
import { cachedOff } from './data/offCache';
import { deleteUser, findUser, inviteUser, recordLogin, type User } from './data/users';
import { offClient } from './off';
import { handleApp } from './app/routes';
import { aiOn } from './coach/ai';
import { runPlain } from './channels/plain';
import { handleTelegram, TelegramApi, type TelegramEnv } from './channels/telegram';
import { conversationFor } from './coach/conversationObject';
import { createServer } from './server';

export { ConversationObject } from './coach/conversationObject';

/** What completeAuthorization() stored for the token: the signed-in person. */
interface Props {
  userId: string;
  email: string;
}
// REVIEW_LOGIN is an optional secret (wrangler secret put REVIEW_LOGIN), so it is not in the generated Env.
// RESEND_API_KEY is an optional secret too: with it sign-in and invitation emails go through Resend (to any address), else through Cloudflare.
// OPENAI_APPS_CHALLENGE is the domain-verification token from OpenAI's plugin portal (wrangler secret put OPENAI_APPS_CHALLENGE).
type OptionalSecrets = { RESEND_API_KEY?: string; OPENAI_APPS_CHALLENGE?: string };
type EnvWithOAuth = Env & { OAUTH_PROVIDER: OAuthHelpers; REVIEW_LOGIN?: string } & OptionalSecrets;

const adminEmails = (env: Env) => (env.ADMIN_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);

/** The reviewers' fixed-code sign-in, never for an admin address (the owner's invitation tools must stay behind a real email). */
function reviewLogin(env: EnvWithOAuth) {
  const review = parseReviewLogin(env.REVIEW_LOGIN);
  return review && !adminEmails(env).includes(review.email) ? review : undefined;
}

const DEV_EMAIL = 'dev@localhost';
const DAY = 86_400;

/** Serves MCP for one signed-in person (one fresh server per request). */
async function serveMcp(request: Request, env: Env & OptionalSecrets & { REVIEW_LOGIN?: string }, user: Pick<User, 'id' | 'email'>, oauth?: OAuthHelpers): Promise<Response> {
  const handler = createMcpHandler(
    () =>
      createServer({
        off: cachedOff(env.DB, offClient()),
        db: env.DB,
        publicUrl: env.PUBLIC_URL,
        user,
        isAdmin: adminEmails(env).includes(user.email.toLowerCase()),
        isReviewer: parseReviewLogin(env.REVIEW_LOGIN)?.email === user.email.toLowerCase(),
        mailer: mailerFor(env),
        contact: env.CONTACT_EMAIL,
        telegramBot: (env as TelegramEnv).TELEGRAM_BOT_USERNAME,
        deleteAccount: async () => {
          // Sign out everywhere first, then erase the data.
          if (oauth) for (const g of (await oauth.listUserGrants(user.id)).items) await oauth.revokeGrant(g.id, user.id);
          await deleteUser(env.DB, user);
          // The chat history and anything waiting for the coach go too.
          // (Absent only in the test environment, which has no Durable Objects.)
          if (env.CONVERSATIONS) await conversationFor(env, user.id).erase();
        },
      }),
    { onerror: (e) => console.error('mcp', e.message) },
  );
  return handler.fetch(request);
}

const LANDING_URL = 'https://fitwell.fyi/';

const site = {
  async fetch(request: Request, env: EnvWithOAuth & OptionalSecrets, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/authorize' || url.pathname === '/authorize/link') {
      return handleAuthorize(request, { db: env.DB, oauth: env.OAUTH_PROVIDER, mailer: mailerFor(env), publicUrl: env.PUBLIC_URL, review: reviewLogin(env) });
    }
    if (url.pathname === '/request-access') {
      const notify = { mailer: mailerFor(env), to: env.CONTACT_EMAIL, waitUntil: (p: Promise<unknown>) => ctx.waitUntil(p) };
      return handleRequestAccess(request, { db: env.DB, contact: env.CONTACT_EMAIL, notify });
    }
    if (url.pathname === '/unsubscribe') return handleUnsubscribe(request, { db: env.DB });
    if (url.pathname === '/import' || url.pathname === '/import/chunk' || url.pathname === '/import/finish') return handleImport(request, { db: env.DB });
    if (url.pathname === '/privacy') return page('Fitwell privacy notice', privacyBody(env.CONTACT_EMAIL, aiOn(env)));
    if (url.pathname === '/support') return page('Fitwell support', supportBody(env.CONTACT_EMAIL));
    if (url.pathname === '/terms') return page('Fitwell terms of service', termsBody(env.CONTACT_EMAIL, aiOn(env)));
    // OpenAI's plugin portal proves we own the server's host: it gives a token, we answer it as plain text (only while the secret is set).
    if (url.pathname === '/.well-known/openai-apps-challenge' && env.OPENAI_APPS_CHALLENGE) {
      return new Response(env.OPENAI_APPS_CHALLENGE.trim(), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
    }
    const icon = ICONS[url.pathname];
    if (icon) return new Response(Uint8Array.from(atob(icon.base64), (c) => c.charCodeAt(0)), { headers: { 'content-type': icon.type, 'cache-control': 'public, max-age=86400' } });
    // The page about Fitwell for Claude, with how to add the connector, is the landing page (apps/landing). It used to be
    // /about/ here, so old links to it go there too.
    if (url.pathname === '/' || url.pathname === '/about' || url.pathname.startsWith('/about/')) return Response.redirect(LANDING_URL, 301);
    return new Response('Not found', { status: 404 });
  },
};

let provider: OAuthProvider<Env> | null = null;
function oauthProvider(env: Env): OAuthProvider<Env> {
  provider ??= new OAuthProvider<Env>({
    apiRoute: '/mcp',
    apiHandler: {
      async fetch(request, env, ctx) {
        const props = (ctx as ExecutionContext<Props>).props;
        // A token outlives a deleted account until it expires; refuse it as soon as the person is gone.
        const user = await findUser(env.DB, props.userId);
        if (!user) return new Response('This Fitwell account no longer exists.', { status: 401 });
        return serveMcp(request, env, user, (env as EnvWithOAuth).OAUTH_PROVIDER);
      },
    },
    defaultHandler: site as unknown as ExportedHandler<Env>,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register',
    clientIdMetadataDocumentEnabled: true,
    scopesSupported: [SCOPE],
    requiredScopes: [SCOPE],
    resourceMetadata: { resource: `${env.PUBLIC_URL}/mcp`, authorization_servers: [env.PUBLIC_URL] },
    // Stay signed in while Claude keeps using it; a grant idle for 60 days expires.
    refreshTokenIdleTTL: 60 * DAY,
  });
  return provider;
}

const isLocal = (url: URL) => url.hostname === '127.0.0.1' || url.hostname === 'localhost';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    // Local development only: /mcp without sign-in, as a fixed dev person. Never on a public host, and never
    // for a request that carries a token (so the real sign-in can be tried locally too).
    if (url.pathname === '/mcp' && env.DEV_UNAUTHENTICATED === 'true' && isLocal(url) && !request.headers.has('Authorization')) {
      const user = await inviteUser(env.DB, DEV_EMAIL, 'Dev');
      if (!user.last_login_at) await recordLogin(env.DB, user.id);
      return serveMcp(request, env, user);
    }
    // Telegram delivers messages here, authenticated by the secret it was given with the webhook (not by OAuth). Absent until the bot is set up.
    if (url.pathname === '/channels/telegram') {
      const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret } = env as TelegramEnv;
      if (!token || !secret) return new Response('Not found', { status: 404 });
      return handleTelegram(request, {
        db: env.DB,
        secret,
        api: new TelegramApi(token),
        mailer: mailerFor(env as EnvWithOAuth),
        ai: aiOn(env),
        publicUrl: env.PUBLIC_URL,
        plain: (userId, command) => runPlain({ db: env.DB, serverDeps: (user) => ({ off: cachedOff(env.DB, offClient()), db: env.DB, publicUrl: env.PUBLIC_URL, user, deleteAccount: async () => { throw new Error('Not available here.'); } }) }, userId, command),
        enqueue: (userId, item) => conversationFor(env, userId).enqueue(userId, item),
        forget: (userId) => conversationFor(env, userId).erase(),
        waitUntil: (p) => ctx.waitUntil(p),
      });
    }
    // The Telegram Mini App: its page and the person's data for it, authenticated by what Telegram signed (src/app). Absent until the bot is set up.
    if (url.pathname === '/app/view' || url.pathname === '/app/mcp') {
      const token = (env as TelegramEnv).TELEGRAM_BOT_TOKEN;
      if (!token) return new Response('Not found', { status: 404 });
      return handleApp(request, {
        db: env.DB,
        botToken: token,
        serverDeps: (user) => ({
          off: cachedOff(env.DB, offClient()),
          db: env.DB,
          publicUrl: env.PUBLIC_URL,
          user,
          deleteAccount: async () => {
            throw new Error('Not available here.');
          },
        }),
      });
    }
    return oauthProvider(env).fetch(request, env, ctx);
  },
  // The hourly cron (wrangler.jsonc triggers): sends the email digests that are due in each person's own local time.
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const reviewEmail = parseReviewLogin((env as EnvWithOAuth).REVIEW_LOGIN)?.email;
    const skip = (email: string) => email === DEV_EMAIL || email.toLowerCase() === reviewEmail;
    // Once a day, at 06:00 UTC: what the coach cost yesterday, as one log line for the owner (the limits are tuned from it).
    if (new Date().getUTCHours() === 6) {
      ctx.waitUntil(
        costReport(env.DB, new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)).then(
          (r) => r.messages && console.log('coach_cost', JSON.stringify({ ...r, costUsd: r.costMicros / 1e6, topCostUsd: r.topCostMicros / 1e6 })),
          (e) => console.error('coach_cost', e instanceof Error ? e.message : String(e)),
        ),
      );
    }
    ctx.waitUntil(
      runChallenges({ db: env.DB, mailer: mailerFor(env as EnvWithOAuth), publicUrl: env.PUBLIC_URL, skip }).then((r) => {
        if (r.closed || r.emailed || r.failed) console.log('challenges', JSON.stringify(r));
      }),
    );
    ctx.waitUntil(
      runDigests({ db: env.DB, mailer: mailerFor(env as EnvWithOAuth), publicUrl: env.PUBLIC_URL, chat: chatDelivery(env.DB, env), skip: (email) => email === DEV_EMAIL || email.toLowerCase() === reviewEmail }).then((r) => {
        if (r.weekly || r.nudge || r.assigned || r.coach || r.morning || r.failed) console.log('digests', JSON.stringify(r));
      }),
    );
  },
} satisfies ExportedHandler<Env>;
