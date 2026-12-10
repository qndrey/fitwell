// What every chat app connector (Telegram, WhatsApp, iMessage) looks like to the coach. The coach never knows which app it is in beyond this.
import type { Channel } from '../data/channels';

export type { Channel };

/** What the coach sends back. A connector renders it in its app's own way (buttons, a list, plain text). */
export type CoachReply =
  | { type: 'text'; text: string }
  /** A change waiting for a yes. `action` is built from the real tool call and must always be shown; `text` is the model's own sentence. */
  | { type: 'confirm'; text: string; action: string; /** The change this belongs to: the Yes/No buttons carry it back, so an old button cannot answer a newer question. */ id: string };

export interface Recipient {
  channel: Channel;
  externalId: string;
}

export interface ChannelSender {
  send(to: Recipient, reply: CoachReply): Promise<void>;
  /** "typing…" while a turn runs, where the app has it. */
  typing?(to: Recipient): Promise<void>;
}
