// Photos and voice notes from Telegram, made readable for the coach: a photo becomes an image block, a voice note becomes its transcript.
import type { Block } from '../../coach/types';
import { MediaError, type MediaRef } from '../types';
import type { TelegramApi } from './api';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_VOICE_SECONDS = 120;
/** A two-minute voice note is well under this; the cap only stops a huge file sent as "voice". */
export const MAX_VOICE_BYTES = 10 * 1024 * 1024;

export const PHOTO_TOO_BIG = 'That photo is too big (5 MB at most). Send a smaller one.';
export const VOICE_TOO_LONG = 'Voice notes can be 2 minutes at most. Send a shorter one, or type it.';
export const VOICE_NOT_SET_UP = 'I cannot listen to voice notes here yet. Please type it.';
export const VOICE_FAILED = 'I could not turn that voice note into text. Please type it.';
export const VOICE_EMPTY = 'I could not hear anything in that voice note. Try again, or type it.';

/** Speech to text, behind one function so the model behind it can be swapped without touching the rest. */
export interface Transcriber {
  transcribe(audio: ArrayBuffer): Promise<string>;
}

/** Workers AI's Whisper. Cloudflare does not list OGG/Opus (what Telegram voice notes are) among its formats: a failure is logged and the person is asked to type. */
export function whisper(ai: Ai): Transcriber {
  return {
    async transcribe(audio) {
      const out = (await (ai as unknown as { run(model: string, input: { audio: string }): Promise<{ text?: string }> }).run('@cf/openai/whisper-large-v3-turbo', { audio: toBase64(audio) })) ?? {};
      return (out.text ?? '').trim();
    },
  };
}

/** Base64 without Buffer (the Worker has none): in slices, so a large file does not overflow the argument limit. */
export function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

const TYPES: Record<string, 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

export async function resolveTelegramMedia(api: TelegramApi, ref: MediaRef, transcriber: Transcriber | undefined, log?: (event: string, detail: Record<string, unknown>) => void): Promise<Block[]> {
  if (ref.media === 'photo') {
    const file = await api.getFile(ref.fileId);
    if (!file.file_path) throw new MediaError('I could not get that photo. Try sending it again.');
    if ((file.file_size ?? 0) > MAX_PHOTO_BYTES) throw new MediaError(PHOTO_TOO_BIG);
    const bytes = await api.download(file.file_path);
    if (bytes.byteLength > MAX_PHOTO_BYTES) throw new MediaError(PHOTO_TOO_BIG);
    const ext = /\.([a-z0-9]+)$/i.exec(file.file_path)?.[1]?.toLowerCase() ?? 'jpg';
    return [{ type: 'image', mediaType: TYPES[ext] ?? 'image/jpeg', data: toBase64(bytes) }];
  }

  if ((ref.durationS ?? 0) > MAX_VOICE_SECONDS) throw new MediaError(VOICE_TOO_LONG);
  if (!transcriber) throw new MediaError(VOICE_NOT_SET_UP);
  const file = await api.getFile(ref.fileId);
  if (!file.file_path) throw new MediaError('I could not get that voice note. Try sending it again.');
  if ((file.file_size ?? 0) > MAX_VOICE_BYTES) throw new MediaError(VOICE_TOO_LONG);
  const bytes = await api.download(file.file_path);
  if (bytes.byteLength > MAX_VOICE_BYTES) throw new MediaError(VOICE_TOO_LONG);
  let text: string;
  try {
    text = await transcriber.transcribe(bytes);
  } catch (e) {
    log?.('transcribe_failed', { error: e instanceof Error ? e.message : 'unknown' });
    throw new MediaError(VOICE_FAILED);
  }
  if (!text) throw new MediaError(VOICE_EMPTY);
  // Marked, because speech to text makes mistakes (the chat note tells the coach to check numbers that sound odd).
  return [{ type: 'text', text: `[Voice note, transcribed by machine and possibly inexact] ${text}` }];
}
