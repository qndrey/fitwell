// The WhatsApp connector: registers its sender, and exposes the webhook for the Worker's router.
import { registerConnector } from '../registry';
import type { ChannelSender } from '../types';
import { WhatsAppApi, WhatsAppError } from './api';
import { resolveWhatsAppMedia } from './media';
import { renderReply } from './render';
import { sendViews, type ViewLinks } from './views';
import { whisper, type Transcriber } from '../telegram/media';

/** The four are secrets (wrangler secret put): the access token, the app secret, the phone number's id and the verify token typed in Meta's console. */
export type WhatsAppEnv = Env & { WHATSAPP_TOKEN?: string; WHATSAPP_APP_SECRET?: string; WHATSAPP_PHONE_ID?: string; WHATSAPP_VERIFY_TOKEN?: string };

/** Whether WhatsApp is set up on this server: all four secrets are there. */
export const whatsappOn = (env: Env): boolean => {
  const e = env as WhatsAppEnv;
  return Boolean(e.WHATSAPP_TOKEN && e.WHATSAPP_APP_SECRET && e.WHATSAPP_PHONE_ID && e.WHATSAPP_VERIFY_TOKEN);
};

export function whatsappSender(api: WhatsAppApi, transcriber?: Transcriber, links?: ViewLinks): ChannelSender {
  return {
    resolve: (ref) => resolveWhatsAppMedia(api, ref, transcriber, (event, detail) => console.log('coach', event, JSON.stringify(detail))),
    async send(to, reply) {
      try {
        for (const part of renderReply(reply)) {
          if (part.kind === 'text') await api.sendText(to.externalId, part.text);
          else await api.sendButtons(to.externalId, part.text, part.buttons);
        }
        if (reply.type === 'text') await sendViews(api, to.externalId, reply.views ?? [], links);
      } catch (e) {
        // More than 24 hours since they last wrote: WhatsApp refuses a free-form message, and there is nothing to send until they write again.
        if (e instanceof WhatsAppError && e.windowClosed) return;
        throw e;
      }
    },
    // No typing here: WhatsApp's "typing…" belongs to a message (markRead), which the webhook sets when the message arrives.
  };
}

registerConnector('whatsapp', (env) => {
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: phoneId, WHATSAPP_APP_SECRET: secret } = env as WhatsAppEnv;
  const ai = (env as { AI?: Ai }).AI;
  return token && phoneId ? whatsappSender(new WhatsAppApi(token, phoneId), ai ? whisper(ai) : undefined, secret ? { publicUrl: env.PUBLIC_URL, secret } : undefined) : undefined;
});

export { handleWhatsApp } from './webhook';
export { WhatsAppApi } from './api';
