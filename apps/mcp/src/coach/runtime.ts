// What one turn of the coach runs on in the Worker: the person, the model, the tools. (Tests build their own: see tests/conversation.test.ts.)
import Anthropic from '@anthropic-ai/sdk';
import { CAPABILITIES } from '../channels/registry';
import type { Channel } from '../data/channels';
import { mailerFor } from '../auth/mailer';
import { cachedOff } from '../data/offCache';
import { UserData } from '../data/userData';
import { findUser } from '../data/users';
import { offClient } from '../off';
import { anthropicProvider } from './providers/anthropic';
import { COACH_SYSTEM, turnContext } from './prompt';
import { FAST_TOOLS, toolboxFor } from './tools';
import type { Tier } from './router';
import { usageOn } from '../data/channels';
import { LIMIT_REPLY, limitsFrom, overLimit, usageDay } from './limits';
import type { TurnRuntime } from './conversation';

/**
 * ANTHROPIC_API_KEY is a secret (wrangler secret put ANTHROPIC_API_KEY). The models are plain vars: COACH_MODEL_FAST for everyday messages and
 * COACH_MODEL_SMART for photos, plans and the harder questions (T10). COACH_MODEL is the old single setting: alone it means one model for everything.
 */
export type CoachEnv = Env & { ANTHROPIC_API_KEY?: string; COACH_MODEL?: string; COACH_MODEL_FAST?: string; COACH_MODEL_SMART?: string; COACH_DAILY_MESSAGES?: string; COACH_DAILY_USD?: string; RESEND_API_KEY?: string };

export const DEFAULT_FAST_MODEL = 'claude-haiku-5-5';
export const DEFAULT_SMART_MODEL = 'claude-sonnet-5-5';

/**
 * The model of each tier. Routing is on when there is a fast model: COACH_MODEL_FAST, or the default when nothing is set. It is off (every message
 * on the smart model, with every tool) when COACH_MODEL_FAST is set to an empty string, which is the way back, or when only the old COACH_MODEL is set.
 */
export function modelsFor(env: CoachEnv): { fast: string | null; smart: string } {
  const smart = env.COACH_MODEL_SMART || env.COACH_MODEL || DEFAULT_SMART_MODEL;
  const fast = env.COACH_MODEL_FAST !== undefined ? env.COACH_MODEL_FAST.trim() : env.COACH_MODEL ? '' : DEFAULT_FAST_MODEL;
  return { fast: fast || null, smart };
}

export const routingOn = (env: CoachEnv): boolean => modelsFor(env).fast !== null;

export async function startTurn(env: CoachEnv, userId: string, channel: Channel, tier: Tier = 'smart', now = new Date()): Promise<TurnRuntime> {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
  const user = await findUser(env.DB, userId);
  if (!user) throw new Error('This Fitwell account no longer exists.');
  const timeZone = (await new UserData(env.DB, userId).profile()).timeZone;
  const capabilities = CAPABILITIES[channel];
  const models = modelsFor(env);
  const fast = tier === 'fast' && models.fast !== null;
  const toolbox = await toolboxFor(
    {
      off: cachedOff(env.DB, offClient()),
      db: env.DB,
      publicUrl: env.PUBLIC_URL,
      user,
      mailer: mailerFor(env),
      contact: env.CONTACT_EMAIL,
      chatApps: true,
      // Not offered to the coach (CHAT_EXCLUDED): removing an account is for Claude or the support email.
      deleteAccount: async () => {
        throw new Error('Not available in chat.');
      },
    },
    // open_view only where the app can open a view. The fast tier gets the short list of tools, and a way to pass a message on.
    { views: capabilities.views !== 'none', ...(fast ? { only: FAST_TOOLS, handOver: true } : {}) },
  );
  // Server-side refusal fallback is for the smart model; the fast one has none (Haiku), so a refusal there is handed over by the loop.
  const provider = anthropicProvider(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY }), { refusalFallback: !fast });
  return {
    deps: { provider, toolbox, model: fast ? models.fast! : models.smart, system: COACH_SYSTEM, context: turnContext({ channel, now, timeZone, capabilities, contact: env.CONTACT_EMAIL }) },
    day: usageDay(now),
    classifyError: (e) => provider.classifyError(e),
    close: () => toolbox.close(),
  };
}

/** The "back tomorrow" reply when the person has used today's allowance (see limits.ts), else null. */
export async function limitReply(env: CoachEnv, userId: string, now = new Date()): Promise<string | null> {
  return overLimit(await usageOn(env.DB, userId, usageDay(now)), limitsFrom(env)) ? LIMIT_REPLY : null;
}
