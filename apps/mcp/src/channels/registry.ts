// Which connector sends for which app. Connectors register here as they are built (Telegram in T3, WhatsApp in W2, iMessage in I2);
// until one exists the coach has nowhere to answer and says so in the log.
import type { Capabilities } from '../coach/prompt';
import type { ChannelIdentity } from '../data/channels';
import type { Channel, ChannelSender } from './types';

/** What each app can show. Telegram opens views in a Mini App (T7); WhatsApp sends a link to the same page; iMessage has none yet. */
export const CAPABILITIES: Record<Channel, Capabilities> = {
  telegram: { views: 'miniapp', buttons: true, format: 'html' },
  whatsapp: { views: 'link', buttons: true, format: 'whatsapp' },
  imessage: { views: 'none', buttons: false, format: 'plain' },
};

const connectors = new Map<Channel, (env: Env) => ChannelSender | undefined>();

/** A connector says how to build its sender from the Worker's env (its token, its API address); undefined when it is not configured there. */
export function registerConnector(channel: Channel, make: (env: Env) => ChannelSender | undefined): void {
  connectors.set(channel, make);
}

export function senderFor(env: Env, channel: Channel): ChannelSender | undefined {
  return connectors.get(channel)?.(env);
}

/**
 * Whether the app lets us write first to this person now. Telegram and iMessage always do; WhatsApp only within 24 hours of their last message
 * (after that only approved templates, which come with W3: until then those reminders fall back to email).
 */
export function canTextFirst(identity: Pick<ChannelIdentity, 'channel' | 'lastInboundAt'>, now: number): boolean {
  if (identity.channel !== 'whatsapp') return true;
  return identity.lastInboundAt !== null && now - identity.lastInboundAt < 24 * 3_600_000;
}
