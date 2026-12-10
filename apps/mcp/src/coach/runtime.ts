// What one turn of the coach runs on in the Worker: the person, the model, the tools. (Tests build their own: see tests/conversation.test.ts.)
import Anthropic from '@anthropic-ai/sdk';
import { CAPABILITIES } from '../channels/registry';
import type { Channel } from '../data/channels';
import { mailerFor } from '../auth/mailer';
import { cachedOff } from '../data/offCache';
import { todayIn } from '../data/time';
import { UserData } from '../data/userData';
import { findUser } from '../data/users';
import { offClient } from '../off';
import { anthropicProvider } from './providers/anthropic';
import { COACH_SYSTEM, turnContext } from './prompt';
import { toolboxFor } from './tools';
import { usageOn } from '../data/channels';
import { LIMIT_REPLY, limitsFrom, overLimit } from './limits';
import type { TurnRuntime } from './conversation';

/** ANTHROPIC_API_KEY is a secret (wrangler secret put ANTHROPIC_API_KEY); COACH_MODEL is an optional var that overrides the default. */
export type CoachEnv = Env & { ANTHROPIC_API_KEY?: string; COACH_MODEL?: string; COACH_DAILY_MESSAGES?: string; COACH_DAILY_USD?: string; RESEND_API_KEY?: string };

export const DEFAULT_COACH_MODEL = 'claude-opus-5-5';

export async function startTurn(env: CoachEnv, userId: string, channel: Channel, now = new Date()): Promise<TurnRuntime> {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
  const user = await findUser(env.DB, userId);
  if (!user) throw new Error('This Fitwell account no longer exists.');
  const timeZone = (await new UserData(env.DB, userId).profile()).timeZone;
  const capabilities = CAPABILITIES[channel];
  const toolbox = await toolboxFor(
    {
    off: cachedOff(env.DB, offClient()),
    db: env.DB,
    publicUrl: env.PUBLIC_URL,
    user,
    mailer: mailerFor(env),
    contact: env.CONTACT_EMAIL,
    // Not offered to the coach (CHAT_EXCLUDED): removing an account is for Claude or the support email.
    deleteAccount: async () => {
      throw new Error('Not available in chat.');
    },
    },
    // open_view only where the app can open a view.
    { views: capabilities.views !== 'none' },
  );
  const provider = anthropicProvider(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), { refusalFallback: true });
  return {
    deps: { provider, toolbox, model: env.COACH_MODEL || DEFAULT_COACH_MODEL, system: COACH_SYSTEM, context: turnContext({ channel, now, timeZone, capabilities, contact: env.CONTACT_EMAIL }) },
    day: todayIn(timeZone, now),
    classifyError: (e) => provider.classifyError(e),
    close: () => toolbox.close(),
  };
}

/** The "back tomorrow" reply when the person has used today's allowance (see limits.ts), else null. */
export async function limitReply(env: CoachEnv, userId: string, now = new Date()): Promise<string | null> {
  const day = todayIn((await new UserData(env.DB, userId).profile()).timeZone, now);
  return overLimit(await usageOn(env.DB, userId, day), limitsFrom(env)) ? LIMIT_REPLY : null;
}
