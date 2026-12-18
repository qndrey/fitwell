// Checks an Anthropic key before it is saved: one call of one token to the model the person chose. That proves the key, its credit and its access to the
// model in one go (a models list would not show an empty balance). It costs a fraction of a cent, on their key. Nothing of the key is kept or logged.
import Anthropic from '@anthropic-ai/sdk';

export type KeyCheck = { ok: true } | { ok: false; reason: 'bad_key' | 'no_credit' | 'no_model' | 'rate_limited' | 'unavailable' };

/** `doFetch`: only for tests, which have no network. */
export async function checkAnthropicKey(apiKey: string, model: string, doFetch?: typeof fetch): Promise<KeyCheck> {
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000, ...(doFetch ? { fetch: doFetch } : {}) });
  try {
    await client.messages.create({ model, max_tokens: 1, messages: [{ role: 'user', content: 'hi' }] });
    return { ok: true };
  } catch (e) {
    if (!(e instanceof Anthropic.APIError)) return { ok: false, reason: 'unavailable' };
    if (e.status === 401 || e.status === 403) return { ok: false, reason: 'bad_key' };
    if (e.status === 402 || (e.status === 400 && /credit balance/i.test(e.message))) return { ok: false, reason: 'no_credit' };
    if (e.status === 404) return { ok: false, reason: 'no_model' };
    if (e.status === 429) return { ok: false, reason: 'rate_limited' };
    return { ok: false, reason: 'unavailable' };
  }
}

export const KEY_CHECK_TEXT: Record<Exclude<KeyCheck, { ok: true }>['reason'], string> = {
  bad_key: 'Anthropic did not accept that key. Check that you copied all of it, and that it has not been revoked.',
  no_credit: 'The key works, but the account has no credit. Add credit in the Anthropic Console (Plans & Billing), then save the key again.',
  no_model: 'That key has no access to the model you chose. Pick another, or check the key in the Anthropic Console.',
  rate_limited: 'Anthropic says that key is being used too fast right now. Wait a minute and try again.',
  unavailable: 'I could not reach Anthropic to check the key. Try again in a minute.',
};
