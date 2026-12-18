// What every chat app connector (Telegram, WhatsApp, iMessage) looks like to the coach. The coach never knows which app it is in beyond this.
import type { MiniAppViewName, WorkoutStart } from '../app/views';
import type { Block } from '../coach/types';
import type { Channel } from '../data/channels';

export type { Channel };

/** What the coach sends back. A connector renders it in its app's own way (buttons, a list, plain text). */
export type CoachReply =
  /** `views`: buttons under the text that open one of the person's views in the app (where the app can: Telegram's Mini App). */
  | { type: 'text'; text: string; views?: ViewRequest[] }
  /** A change waiting for a yes. `action` is built from the real tool call and must always be shown; `text` is the model's own sentence. */
  | { type: 'confirm'; text: string; action: string; /** The change this belongs to: the Yes/No buttons carry it back, so an old button cannot answer a newer question. */ id: string };

/** A view the coach wants to offer: which one, and for the lift view the exercise. */
export interface ViewRequest {
  view: MiniAppViewName;
  query?: string;
  /** For the workout view: which workout it starts. */
  start?: WorkoutStart;
  /** The button's own words, when the view's name is not enough (the name of a workout). */
  label?: string;
}

export interface Recipient {
  channel: Channel;
  externalId: string;
}

/**
 * A photo or a voice note the person sent, by reference: the file stays at the app until the turn that needs it (a Durable Object value is
 * limited to 2 MB, and the bytes are only worth fetching, and paying to transcribe, when the coach is about to read them).
 */
export interface MediaRef {
  type: 'media';
  media: 'photo' | 'voice';
  fileId: string;
  durationS?: number;
}

/** A media file that cannot be used; the message is meant for the person ("That photo is too big (5 MB at most)."). */
export class MediaError extends Error {}

export interface ChannelSender {
  send(to: Recipient, reply: CoachReply): Promise<void>;
  /** Fetches a photo (as an image block) or transcribes a voice note (as a text block). Throws MediaError for what the person should hear about. */
  resolve?(ref: MediaRef): Promise<Block[]>;
  /** "typing…" while a turn runs, where the app has it. */
  typing?(to: Recipient): Promise<void>;
}
