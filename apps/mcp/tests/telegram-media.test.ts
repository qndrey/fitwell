import { describe, expect, it } from 'vitest';
import { TelegramApi } from '../src/channels/telegram/api';
import { MAX_PHOTO_BYTES, MAX_VOICE_BYTES, PHOTO_TOO_BIG, resolveTelegramMedia, toBase64, VOICE_EMPTY, VOICE_FAILED, VOICE_NOT_SET_UP, VOICE_TOO_LONG, whisper, type Transcriber } from '../src/channels/telegram/media';
import { MediaError, type MediaRef } from '../src/channels/types';

/** A Telegram with one file: getFile tells its path and size, and the file address returns its bytes. */
function telegramWith(file: { path?: string; size?: number; bytes: Uint8Array }) {
  const urls: string[] = [];
  const doFetch = (async (url: string) => {
    urls.push(url);
    if (url.endsWith('/getFile')) return new Response(JSON.stringify({ ok: true, result: { ...(file.path ? { file_path: file.path } : {}), ...(file.size !== undefined ? { file_size: file.size } : {}) } }));
    return new Response(file.bytes as unknown as BodyInit);
  }) as unknown as typeof fetch;
  return { api: new TelegramApi('1:T', doFetch), urls };
}

const photo: MediaRef = { type: 'media', media: 'photo', fileId: 'f1' };
const voice = (durationS = 10): MediaRef => ({ type: 'media', media: 'voice', fileId: 'v1', durationS });
const fixed = (text: string): Transcriber => ({ transcribe: async () => text });
const message = async (p: Promise<unknown>) => (await p.then(() => 'resolved', (e: unknown) => e)) as MediaError | string;

describe('base64', () => {
  it('round-trips bytes, including a file larger than one slice', () => {
    const bytes = new Uint8Array(100_000).map((_, i) => (i * 7) % 256);
    const back = Uint8Array.from(atob(toBase64(bytes.buffer)), (c) => c.charCodeAt(0));
    expect(back.length).toBe(bytes.length);
    expect(back.every((b, i) => b === bytes[i])).toBe(true);
  });
});

describe('photos', () => {
  it('are downloaded and handed over as an image block', async () => {
    const { api, urls } = telegramWith({ path: 'photos/file_1.jpg', size: 3, bytes: new Uint8Array([1, 2, 3]) });
    expect(await resolveTelegramMedia(api, photo, undefined)).toEqual([{ type: 'image', mediaType: 'image/jpeg', data: toBase64(new Uint8Array([1, 2, 3]).buffer) }]);
    expect(urls).toEqual(['https://api.telegram.org/bot1:T/getFile', 'https://api.telegram.org/file/bot1:T/photos/file_1.jpg']);
  });

  it('keep the type the file path names', async () => {
    const { api } = telegramWith({ path: 'photos/x.webp', bytes: new Uint8Array([1]) });
    expect((await resolveTelegramMedia(api, photo, undefined))[0]).toMatchObject({ mediaType: 'image/webp' });
  });

  it('are refused when Telegram says they are too big, before anything is downloaded', async () => {
    const { api, urls } = telegramWith({ path: 'p.jpg', size: MAX_PHOTO_BYTES + 1, bytes: new Uint8Array() });
    const e = await message(resolveTelegramMedia(api, photo, undefined));
    expect(e).toBeInstanceOf(MediaError);
    expect((e as MediaError).message).toBe(PHOTO_TOO_BIG);
    expect(urls).toEqual(['https://api.telegram.org/bot1:T/getFile']);
  });

  it('are refused when the bytes turn out bigger than the size said', async () => {
    const { api } = telegramWith({ path: 'p.jpg', size: 10, bytes: new Uint8Array(MAX_PHOTO_BYTES + 1) });
    expect(((await message(resolveTelegramMedia(api, photo, undefined))) as MediaError).message).toBe(PHOTO_TOO_BIG);
  });

  it('are refused, in words, when Telegram gives no file', async () => {
    const { api } = telegramWith({ bytes: new Uint8Array() });
    expect(await message(resolveTelegramMedia(api, photo, undefined))).toBeInstanceOf(MediaError);
  });
});

describe('voice notes', () => {
  const ogg = new Uint8Array([79, 103, 103, 83]);

  it('become their transcript, marked as machine text', async () => {
    const { api } = telegramWith({ path: 'voice/v.oga', size: 4, bytes: ogg });
    const got = await resolveTelegramMedia(api, voice(), fixed('two eggs and toast'));
    expect(got).toEqual([{ type: 'text', text: '[Voice note, transcribed by machine and possibly inexact] two eggs and toast' }]);
  });

  it('hand the audio to the transcriber unchanged', async () => {
    const { api } = telegramWith({ path: 'voice/v.oga', size: 4, bytes: ogg });
    let heard = 0;
    await resolveTelegramMedia(api, voice(), { transcribe: async (a) => ((heard = a.byteLength), 'ok') });
    expect(heard).toBe(4);
  });

  it('are refused when too long, without downloading', async () => {
    const { api, urls } = telegramWith({ path: 'v.oga', bytes: ogg });
    expect(((await message(resolveTelegramMedia(api, voice(121), fixed('x')))) as MediaError).message).toBe(VOICE_TOO_LONG);
    expect(urls).toEqual([]);
  });

  it('are refused when the file is far larger than a short voice note can be', async () => {
    const { api } = telegramWith({ path: 'v.oga', size: MAX_VOICE_BYTES + 1, bytes: ogg });
    expect(((await message(resolveTelegramMedia(api, voice(), fixed('x')))) as MediaError).message).toBe(VOICE_TOO_LONG);
  });

  it('say so when there is no transcriber', async () => {
    const { api } = telegramWith({ path: 'v.oga', bytes: ogg });
    expect(((await message(resolveTelegramMedia(api, voice(), undefined))) as MediaError).message).toBe(VOICE_NOT_SET_UP);
  });

  it('ask the person to type when the transcriber fails, and log why', async () => {
    const { api } = telegramWith({ path: 'v.oga', bytes: ogg });
    const logged: string[] = [];
    const failing: Transcriber = { transcribe: async () => { throw new Error('unsupported audio format'); } };
    expect(((await message(resolveTelegramMedia(api, voice(), failing, (e, d) => logged.push(`${e}:${d.error}`)))) as MediaError).message).toBe(VOICE_FAILED);
    expect(logged).toEqual(['transcribe_failed:unsupported audio format']);
  });

  it('say so when nothing was heard', async () => {
    const { api } = telegramWith({ path: 'v.oga', bytes: ogg });
    expect(((await message(resolveTelegramMedia(api, voice(), fixed('')))) as MediaError).message).toBe(VOICE_EMPTY);
  });
});

describe('the Whisper transcriber', () => {
  it('sends the audio as base64 to the Whisper model and reads the text', async () => {
    const calls: { model: string; input: { audio: string } }[] = [];
    const ai = { run: async (model: string, input: { audio: string }) => (calls.push({ model, input }), { text: '  hello there \n' }) } as unknown as Ai;
    expect(await whisper(ai).transcribe(new Uint8Array([1, 2, 3]).buffer)).toBe('hello there');
    expect(calls).toEqual([{ model: '@cf/openai/whisper-large-v3-turbo', input: { audio: 'AQID' } }]);
  });

  it('treats an answer without text as nothing heard', async () => {
    expect(await whisper({ run: async () => ({}) } as unknown as Ai).transcribe(new ArrayBuffer(1))).toBe('');
  });
});
