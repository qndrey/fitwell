// Photos and voice notes from WhatsApp, made readable for the coach: a photo becomes an image block, a voice note becomes its transcript.
// The limits, the texts and the speech to text are the same as in Telegram (src/channels/telegram/media.ts).
import type { Block } from '../../coach/types';
import { MAX_PHOTO_BYTES, MAX_VOICE_BYTES, PHOTO_TOO_BIG, toBase64, VOICE_EMPTY, VOICE_FAILED, VOICE_NOT_SET_UP, VOICE_TOO_LONG, type Transcriber } from '../telegram/media';
import { MediaError, type MediaRef } from '../types';
import type { WhatsAppApi } from './api';

const IMAGE_TYPES: Record<string, 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp'> = { 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png', 'image/gif': 'image/gif', 'image/webp': 'image/webp' };

export async function resolveWhatsAppMedia(api: WhatsAppApi, ref: MediaRef, transcriber: Transcriber | undefined, log?: (event: string, detail: Record<string, unknown>) => void): Promise<Block[]> {
  if (ref.media === 'photo') {
    const info = await api.mediaInfo(ref.fileId);
    if (!info.url) throw new MediaError('I could not get that photo. Try sending it again.');
    if ((info.file_size ?? 0) > MAX_PHOTO_BYTES) throw new MediaError(PHOTO_TOO_BIG);
    const bytes = await api.download(info.url);
    if (bytes.byteLength > MAX_PHOTO_BYTES) throw new MediaError(PHOTO_TOO_BIG);
    const type = IMAGE_TYPES[(info.mime_type ?? 'image/jpeg').split(';')[0]!.trim().toLowerCase()];
    if (!type) throw new MediaError('I can read photos (JPEG, PNG or WebP), not that kind of file.');
    return [{ type: 'image', mediaType: type, data: toBase64(bytes) }];
  }

  if (!transcriber) throw new MediaError(VOICE_NOT_SET_UP);
  const info = await api.mediaInfo(ref.fileId);
  if (!info.url) throw new MediaError('I could not get that voice note. Try sending it again.');
  if ((info.file_size ?? 0) > MAX_VOICE_BYTES) throw new MediaError(VOICE_TOO_LONG);
  const bytes = await api.download(info.url);
  // WhatsApp does not say how long a voice note is: the size is the limit (about 2 minutes of voice is well under it).
  if (bytes.byteLength > MAX_VOICE_BYTES) throw new MediaError(VOICE_TOO_LONG);
  let text: string;
  try {
    text = await transcriber.transcribe(bytes);
  } catch (e) {
    log?.('transcribe_failed', { error: e instanceof Error ? e.message : 'unknown' });
    throw new MediaError(VOICE_FAILED);
  }
  if (!text) throw new MediaError(VOICE_EMPTY);
  return [{ type: 'text', text: `[Voice note, transcribed by machine and possibly inexact] ${text}` }];
}
