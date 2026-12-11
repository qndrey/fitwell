// Sending a digest to a person's chat app (T6). The cron asks who can be texted first right now, and sends there.
import { canTextFirst, senderFor } from '../channels/registry';
import { identitiesOf, type Channel } from '../data/channels';

export interface ChatTarget {
  channel: Channel;
  externalId: string;
}

export interface ChatDelivery {
  /** The chats this person can be texted at now: linked, not paused with /stop, and allowed by the app (WhatsApp only within a day of their last message). */
  targets(userId: string, now: number): Promise<ChatTarget[]>;
  send(to: ChatTarget, text: string): Promise<void>;
}

export function chatDelivery(db: D1Database, env: Env): ChatDelivery {
  return {
    async targets(userId, now) {
      return (await identitiesOf(db, userId)).filter((i) => i.notify && canTextFirst(i, now)).map((i) => ({ channel: i.channel, externalId: i.externalId }));
    },
    async send(to, text) {
      const sender = senderFor(env, to.channel);
      if (!sender) throw new Error(`no ${to.channel} connector`);
      await sender.send(to, { type: 'text', text });
    },
  };
}
