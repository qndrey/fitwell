// GET/POST /settings/key?t=<one-time link>: the one place a person adds their own API key. The link comes from /key in a chat app (single use, 15 minutes,
// a few tries); the key is checked with one call to the provider, then stored encrypted. It never goes through a chat message.
import { escape, page } from '../auth/pages';
import { finishKeyToken, keyInfo, peekKeyToken, saveKey, tryKeyToken } from './keys';
import { checkAnthropicKey, KEY_CHECK_TEXT, type KeyCheck } from './providers/anthropicKey';
import { keyIn } from './providers/keyPatterns';
import { OWN_MODELS, ownModel } from './providers/models';

export interface KeyPageDeps {
  db: D1Database;
  /** KEY_ENCRYPTION_KEY. */
  secret: string;
  /** Tests give a fake: the real check calls Anthropic. */
  check?: (apiKey: string, model: string) => Promise<KeyCheck>;
  now?: () => number;
}

const DEAD_LINK = 'This link has expired, was already used, or has had too many tries. Send /key in the chat for a new one.';

const message = (title: string, text: string, status = 200) => page(title, `<h1>${escape(title)}</h1><div class="card"><p>${escape(text)}</p></div>`, { status });

function form(token: string, current: Awaited<ReturnType<typeof keyInfo>>, error?: string, chosen = 'auto'): string {
  // Each choice is a card with its whole description and the monthly cost: a select cuts that text off on a phone.
  const choices = OWN_MODELS.map(
    (m) => `<label class="choice"><input type="radio" name="model" value="${escape(m.id)}"${m.id === chosen ? ' checked' : ''}><span><strong>${escape(m.label)}</strong><span class="muted small">${escape(m.detail)}</span><span class="muted small">about $${escape(m.approxMonthlyUsd)} a month</span></span></label>`,
  ).join('');
  return `<h1>Your own API key</h1>
<div class="card">
  <p>With your own Anthropic key the coach in your chat app runs on your account: there is no daily limit, and Anthropic bills you for what it uses.</p>
  ${current ? `<p class="muted small">A key ending in <strong>${escape(current.last4)}</strong> is saved${current.lastError ? ' but it stopped working' : ''}. Saving a new one replaces it.</p>` : ''}
  ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}
  <form class="stack" method="post" action="/settings/key" autocomplete="off">
    <input type="hidden" name="t" value="${escape(token)}">
    <label>Anthropic API key<input type="password" name="key" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-…"></label>
    <fieldset><legend>Model</legend>${choices}</fieldset>
    <div class="actions"><button class="primary" type="submit">Check and save</button></div>
  </form>
</div>
<div class="card">
  <p><strong>Good to know</strong></p>
  <p class="small">A Claude Pro or Max subscription does not pay for the API: it is a separate account at console.anthropic.com with its own prepaid credit. Add some credit there first.</p>
  <p class="small">Create a separate key just for Fitwell and give it a monthly spending limit in the Console, so it can never cost more than you decide. You can revoke it there at any time.</p>
  <p class="small">Your messages, photos and the Fitwell data needed for each reply are sent to Anthropic under your own account and terms. Fitwell keeps the key encrypted, shows only its last four characters, and uses it only for your coach. Send /key remove in the chat to take it off.</p>
</div>`;
}

export async function handleKeyPage(request: Request, deps: KeyPageDeps): Promise<Response> {
  const now = deps.now?.() ?? Date.now();
  if (request.method === 'GET') {
    const token = new URL(request.url).searchParams.get('t') ?? '';
    const userId = token ? await peekKeyToken(deps.db, token, now) : null;
    if (!userId) return message('Link not valid', DEAD_LINK, 410);
    return page('Your own API key', form(token, await keyInfo(deps.db, userId)));
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  const field = (name: string) => (typeof data.get(name) === 'string' ? (data.get(name) as string) : '');
  const token = field('t');
  const key = field('key').trim();
  const modelId = field('model');
  // Every try counts, whatever the key is: the link is the only thing that lets a call to the provider be made from here.
  const userId = token ? await tryKeyToken(deps.db, token, now) : null;
  if (!userId) return message('Link not valid', DEAD_LINK, 410);

  const chosen = ownModel(modelId);
  const again = async (error: string) => page('Your own API key', form(token, await keyInfo(deps.db, userId), error, chosen?.id), { status: 400 });
  if (!chosen) return again('Pick one of the models in the list.');
  if (!key) return again('Paste the key.');
  // A key of another provider is not used (so far only Anthropic) and is not sent anywhere.
  const provider = keyIn(key);
  if (provider !== 'Anthropic') return again(provider ? `That looks like a ${provider} key. Only Anthropic keys (starting with sk-ant-) work so far.` : 'That does not look like an Anthropic key. It starts with sk-ant-.');
  if (key.length > 300) return again(KEY_CHECK_TEXT.bad_key);

  const result = await (deps.check ?? checkAnthropicKey)(key, chosen.checkWith);
  if (!result.ok) return again(KEY_CHECK_TEXT[result.reason]);

  const saved = await saveKey(deps.db, deps.secret, userId, { provider: 'anthropic', apiKey: key, model: chosen.id }, now);
  await finishKeyToken(deps.db, token, now);
  return page('Your own API key', `<h1>Your own key is on</h1><div class="card"><p>The key ending in <strong>${escape(saved.last4)}</strong> is saved. The coach now runs on it, with no daily limit.</p><p class="muted small">Go back to your chat and carry on. /key shows its state, /key remove takes it off.</p></div>`);
}
