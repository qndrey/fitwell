// The Telegram connector: registers its sender, and exposes the webhook for the Worker's router.
import { registerConnector } from '../registry';
import type { ChannelSender } from '../types';
import { TelegramApi, TelegramError } from './api';
import { renderReply } from './render';

/** The three are secrets (wrangler secret put): the bot's token, the webhook's secret, and the bot's @name (for the link Claude gives out). */
export type TelegramEnv = Env & { TELEGRAM_BOT_TOKEN?: string; TELEGRAM_WEBHOOK_SECRET?: string; TELEGRAM_BOT_USERNAME?: string };

export function telegramSender(api: TelegramApi): ChannelSender {
  return {
    async send(to, reply) {
      try {
        for (const part of renderReply(reply)) await api.sendMessage(to.externalId, part.text, part.markup);
      } catch (e) {
        // The person blocked the bot: there is nobody to tell.
        if (e instanceof TelegramError && e.blocked) return;
        throw e;
      }
    },
    typing: (to) => api.sendTyping(to.externalId).then(() => undefined),
  };
}

registerConnector('telegram', (env) => {
  const token = (env as TelegramEnv).TELEGRAM_BOT_TOKEN;
  return token ? telegramSender(new TelegramApi(token)) : undefined;
});

export { handleTelegram } from './webhook';
export { TelegramApi } from './api';
