// What one turn of the coach runs on in the Worker: the person, the model, the tools. (Tests build their own: see tests/conversation.test.ts.)
import Anthropic from '@anthropic-ai/sdk';
import { CAPABILITIES } from '../channels/registry';
import type { Channel } from '../data/channels';
import { cachedOff } from '../data/offCache';
import { UserData } from '../data/userData';
import { findUser } from '../data/users';
import { offClient } from '../off';
import { anthropicProvider } from './providers/anthropic';
import { COACH_SYSTEM, turnContext } from './prompt';
import { FAST_TOOLS, toolboxFor } from './tools';
import type { Tier } from './router';
import { usageOn } from '../data/channels';
import { activeKey, type ActiveKey } from './keys';
import { LIMIT_REPLY, limitsFrom, overLimit, usageDay } from './limits';
import type { TurnRuntime } from './conversation';

/**
 * ANTHROPIC_API_KEY is a secret (wrangler secret put ANTHROPIC_API_KEY). The models are plain vars: COACH_MODEL_FAST for everyday messages and
 * COACH_MODEL_SMART for photos, plans and the harder questions (T10). COACH_MODEL is the old single setting: alone it means one model for everything.
 */
export type CoachEnv = Env & { ANTHROPIC_API_KEY?: string; COACH_MODEL?: string; COACH_MODEL_FAST?: string; COACH_MODEL_SMART?: string; COACH_DAILY_MESSAGES?: string; COACH_DAILY_USD?: string; RESEND_API_KEY?: string; KEY_ENCRYPTION_KEY?: string };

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

/** Whether people can add their own API key: only when the server can encrypt it (KEY_ENCRYPTION_KEY). */
export const keysOn = (env: { KEY_ENCRYPTION_KEY?: string }): boolean => Boolean(env.KEY_ENCRYPTION_KEY);

/**
 * The models of a person on their own key: 'auto' is the same routing as ours (a fast model for everyday messages, a smart one for photos and plans);
 * any other choice is that one model for everything.
 */
export function ownModelsFor(choice: string): { fast: string | null; smart: string } {
  return choice === 'auto' ? { fast: DEFAULT_FAST_MODEL, smart: DEFAULT_SMART_MODEL } : { fast: null, smart: choice };
}

/** The turn was set up for the person's own key and it cannot be used any more (removed or refused since): it must not run on ours instead. */
export class OwnKeyUnavailable extends Error {
  constructor() {
    super('The own key this turn was set up for cannot be used any more.');
  }
}

/** `client`: only for tests, which have no network (it makes the Anthropic client for a key). */
export interface StartOptions {
  now?: Date;
  client?: (apiKey: string) => Anthropic;
  /**
   * Whose key the turn must run on, as already decided by the caller (the conversation decides once for the person: whether the coach is there, and
   * whether the daily allowance applies). 'own' with no working key is an error, never a quiet turn on ours; 'ours' ignores a key of their own.
   * Left out: their own key when they have a working one, else ours.
   */
  use?: 'own' | 'ours';
}

export async function startTurn(env: CoachEnv, userId: string, channel: Channel, tier: Tier = 'smart', options: StartOptions = {}): Promise<TurnRuntime> {
  const now = options.now ?? new Date();
  // The person's own key, when they have one that works: the turn then runs on their account, with their model choice, and never on ours.
  const own: ActiveKey | null = options.use === 'ours' ? null : await activeKey(env.DB, env.KEY_ENCRYPTION_KEY, userId);
  if (options.use === 'own' && !own) throw new OwnKeyUnavailable();
  if (!own && !env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY is not set');
  const user = await findUser(env.DB, userId);
  if (!user) throw new Error('This Fitwell account no longer exists.');
  const profile = await new UserData(env.DB, userId).profile();
  const timeZone = profile.timeZone;
  const capabilities = CAPABILITIES[channel];
  const models = own ? ownModelsFor(own.model) : modelsFor(env);
  const fast = tier === 'fast' && models.fast !== null;
  const toolbox = await toolboxFor(
    {
      off: cachedOff(env.DB, offClient()),
      db: env.DB,
      publicUrl: env.PUBLIC_URL,
      user,
      chatApps: true,
      // Not offered to the coach (CHAT_EXCLUDED): removing an account is for Claude or the support email.
      deleteAccount: async () => {
        throw new Error('Not available in chat.');
      },
    },
    // open_view only where the app can open a view. The fast tier gets the short list of tools, and a way to pass a message on.
    { views: capabilities.views !== 'none', ...(fast ? { only: FAST_TOOLS, handOver: true } : {}) },
  );
  const apiKey = own ? own.apiKey : env.ANTHROPIC_API_KEY!;
  const client = options.client ? options.client(apiKey) : new Anthropic({ apiKey });
  // Server-side refusal fallback is for our own key and the smart model (the fast one, Haiku, has none, so a refusal there is handed over by the loop).
  // A person's own key gets a one-hour cache: their traffic is too thin to keep the default five minutes warm, and they cannot share ours.
  const provider = anthropicProvider(client, { refusalFallback: !fast && !own, ...(own ? { cacheTtl: '1h' as const } : {}) });
  return {
    deps: { provider, toolbox, model: fast ? models.fast! : models.smart, system: COACH_SYSTEM, context: turnContext({ channel, now, timeZone, capabilities, contact: env.CONTACT_EMAIL, diet: profile.diet }) },
    day: usageDay(now),
    source: own ? 'own' : 'ours',
    classifyError: (e) => provider.classifyError(e),
    close: () => toolbox.close(),
  };
}

/** The "back tomorrow" reply when the person has used today's allowance (see limits.ts), else null. */
export async function limitReply(env: CoachEnv, userId: string, now = new Date()): Promise<string | null> {
  return overLimit(await usageOn(env.DB, userId, usageDay(now)), limitsFrom(env)) ? LIMIT_REPLY : null;
}
