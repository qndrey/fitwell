// The WhatsApp Cloud API (Meta's Graph API), only what the coach uses. The fetch is injected so tests need no network.
// https://developers.facebook.com/documentation/business-messaging/whatsapp/

const BASE = 'https://graph.facebook.com';
/** Graph API versions are retired after about two years; a retired one is moved up by Meta, so this is a floor to raise now and then, not a deadline. */
export const DEFAULT_VERSION = 'v23.0';

export class WhatsAppError extends Error {
  constructor(
    readonly what: string,
    /** The Graph API's own error code (190: the token, 131047: the 24-hour window is closed, 131030: the number is not on the test list). */
    readonly code: number,
    description: string,
    readonly status: number,
  ) {
    // Meta's own words only: nothing of the request (which carries the token and the person's number) is in an error.
    super(`WhatsApp ${what} failed (${code || status}): ${description}`);
  }
  /** More than 24 hours since the person last wrote: only approved templates may be sent until they write again. */
  get windowClosed(): boolean {
    return this.code === 131047;
  }
  /** In test mode only numbers added in Meta's console can be written to. */
  get notAllowed(): boolean {
    return this.code === 131030;
  }
  /** The access token is wrong or has expired (the temporary one lasts 24 hours). */
  get badToken(): boolean {
    return this.code === 190;
  }
}

export interface ReplyButton {
  /** At most 256 characters; comes back with the tap. */
  id: string;
  /** At most 20 characters: what is on the button. */
  title: string;
}

export interface MediaInfo {
  url: string;
  mime_type?: string;
  file_size?: number;
}

export class WhatsAppApi {
  constructor(
    private readonly token: string,
    private readonly phoneId: string,
    // Not `= fetch`: the global function called as `this.doFetch(...)` gets the object as its receiver, which the Workers runtime refuses ("Illegal invocation").
    private readonly doFetch: typeof fetch = (input, init) => fetch(input, init),
    private readonly version: string = DEFAULT_VERSION,
  ) {}

  private async request<T>(what: string, url: string, init: RequestInit = {}): Promise<T> {
    const res = await this.doFetch(url, { ...init, headers: { authorization: `Bearer ${this.token}`, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    const json = (await res.json().catch(() => null)) as { error?: { message?: string; code?: number } } | null;
    if (!res.ok || json?.error) throw new WhatsAppError(what, json?.error?.code ?? 0, json?.error?.message ?? 'no answer', res.status);
    return json as T;
  }

  /** One message to the person's number (digits, no plus). */
  private message(what: string, to: string, body: Record<string, unknown>) {
    return this.request<{ messages?: { id: string }[] }>(what, `${BASE}/${this.version}/${this.phoneId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, ...body }),
    });
  }

  sendText(to: string, text: string) {
    return this.message('sendText', to, { type: 'text', text: { preview_url: false, body: text } });
  }

  /** Up to three reply buttons under a short text (the text at most 1,024 characters, a title at most 20). */
  sendButtons(to: string, text: string, buttons: ReplyButton[]) {
    return this.message('sendButtons', to, {
      type: 'interactive',
      interactive: { type: 'button', body: { text }, action: { buttons: buttons.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title } })) } },
    });
  }

  /** A text with one button that opens an address (a "call to action" message): the text at most 1,024 characters, the button's words at most 20. */
  sendLink(to: string, text: string, label: string, url: string) {
    return this.message('sendLink', to, { type: 'interactive', interactive: { type: 'cta_url', body: { text }, action: { name: 'cta_url', parameters: { display_text: label, url } } } });
  }

  /** Marks a message as read (the blue ticks) and, when asked, shows "typing…" until the next message or 25 seconds. Best effort: a failure is the caller's to ignore. */
  markRead(messageId: string, typing = false) {
    return this.request('markRead', `${BASE}/${this.version}/${this.phoneId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', status: 'read', message_id: messageId, ...(typing ? { typing_indicator: { type: 'text' } } : {}) }),
    });
  }

  /** Where a photo or voice note the person sent can be fetched (the address works for a few minutes and needs the token). */
  mediaInfo(mediaId: string) {
    return this.request<MediaInfo>('mediaInfo', `${BASE}/${this.version}/${encodeURIComponent(mediaId)}`);
  }

  async download(url: string): Promise<ArrayBuffer> {
    const res = await this.doFetch(url, { headers: { authorization: `Bearer ${this.token}` } });
    if (!res.ok) throw new WhatsAppError('download', 0, 'the file could not be fetched', res.status);
    return res.arrayBuffer();
  }

  /** The number this token writes from, for the check script: whether the token and the number belong together. */
  phoneInfo() {
    return this.request<{ display_phone_number?: string; verified_name?: string; quality_rating?: string }>('phoneInfo', `${BASE}/${this.version}/${this.phoneId}?fields=display_phone_number,verified_name,quality_rating`);
  }
}
