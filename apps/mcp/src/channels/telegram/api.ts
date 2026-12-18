// The Telegram Bot API (https://core.telegram.org/bots/api), only what the coach uses. The fetch is injected so tests need no network.

export class TelegramError extends Error {
  constructor(
    readonly method: string,
    readonly code: number,
    description: string,
    /** Seconds Telegram asks us to wait (code 429). */
    readonly retryAfter?: number,
  ) {
    super(`Telegram ${method} failed (${code}): ${description}`);
  }
  /** The person blocked the bot or deleted the chat: nothing more can be sent to them. */
  get blocked(): boolean {
    return this.code === 403;
  }
}

export interface InlineButton {
  text: string;
  callback_data?: string;
  web_app?: { url: string };
}
export interface InlineKeyboard {
  inline_keyboard: InlineButton[][];
}

export class TelegramApi {
  constructor(
    private readonly token: string,
    // Not `= fetch`: the global function stored on an object and called as `this.doFetch(...)` gets the object as its receiver, which the Workers
    // runtime refuses ("Illegal invocation"). A wrapper calls it the way it must be called. (Tests pass their own, so they cannot see the difference.)
    private readonly doFetch: typeof fetch = (input, init) => fetch(input, init),
  ) {}

  async call<T = true>(method: string, body: Record<string, unknown> = {}): Promise<T> {
    const res = await this.doFetch(`https://api.telegram.org/bot${this.token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as { ok: boolean; result?: T; error_code?: number; description?: string; parameters?: { retry_after?: number } } | null;
    if (!json?.ok) throw new TelegramError(method, json?.error_code ?? res.status, json?.description ?? 'no answer', json?.parameters?.retry_after);
    return json.result as T;
  }

  sendMessage(chatId: string, text: string, markup?: InlineKeyboard, html = true) {
    return this.call<{ message_id: number }>('sendMessage', { chat_id: chatId, text, ...(html ? { parse_mode: 'HTML' } : {}), link_preview_options: { is_disabled: true }, ...(markup ? { reply_markup: markup } : {}) });
  }
  sendTyping(chatId: string) {
    return this.call('sendChatAction', { chat_id: chatId, action: 'typing' });
  }
  answerCallback(callbackQueryId: string, text?: string) {
    return this.call('answerCallbackQuery', { callback_query_id: callbackQueryId, ...(text ? { text } : {}) });
  }
  /** Deletes a message of the person's (a bot may in a private chat within 48 hours): for a pasted API key, which must not stay in the chat. */
  deleteMessage(chatId: string, messageId: number) {
    return this.call('deleteMessage', { chat_id: chatId, message_id: messageId });
  }
  /** Takes the buttons off a message (after they were used, so they cannot be tapped twice). */
  clearButtons(chatId: string, messageId: number) {
    return this.call('editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  }
  setWebhook(url: string, secretToken: string) {
    return this.call('setWebhook', { url, secret_token: secretToken, allowed_updates: ['message', 'callback_query'], max_connections: 20 });
  }
  setCommands(commands: { command: string; description: string }[]) {
    return this.call('setMyCommands', { commands });
  }
  setName(name: string) {
    return this.call('setMyName', { name });
  }
  setDescription(description: string) {
    return this.call('setMyDescription', { description });
  }
  setShortDescription(shortDescription: string) {
    return this.call('setMyShortDescription', { short_description: shortDescription });
  }
  /** Where a file the person sent can be fetched, and its size when Telegram knows it. */
  getFile(fileId: string) {
    return this.call<{ file_path?: string; file_size?: number }>('getFile', { file_id: fileId });
  }
  /** The bytes of a file (Telegram allows 20 MB through the bot API). */
  async download(filePath: string): Promise<ArrayBuffer> {
    const res = await this.doFetch(`https://api.telegram.org/file/bot${this.token}/${filePath}`);
    if (!res.ok) throw new TelegramError('download', res.status, 'the file could not be fetched');
    return res.arrayBuffer();
  }
  getMe() {
    return this.call<{ id: number; username: string }>('getMe');
  }
}
