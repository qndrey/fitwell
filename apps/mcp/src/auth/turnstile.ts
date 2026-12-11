// Cloudflare Turnstile, the robot check on the sign-in email form. It is on only while both the site key (public, a var)
// and the secret key (wrangler secret put TURNSTILE_SECRET) are set, so local development and tests need neither.
// The widget puts a one-time token in the form field `cf-turnstile-response`; the server asks Cloudflare whether it is good
// before it records the request or sends any email. Any doubt (no token, a spent or bad one, Cloudflare unreachable) fails closed.
export const TURNSTILE_FIELD = 'cf-turnstile-response';
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
const MAX_TOKEN = 2048;

export interface Turnstile {
  siteKey: string;
  secret: string;
  /** Defaults to the global fetch; tests pass their own. */
  fetch?: typeof fetch;
}

/** Both keys present, or the check is off. */
export function turnstileFor(env: { TURNSTILE_SITE_KEY?: string; TURNSTILE_SECRET?: string }): Turnstile | undefined {
  const siteKey = (env.TURNSTILE_SITE_KEY ?? '').trim();
  const secret = (env.TURNSTILE_SECRET ?? '').trim();
  return siteKey && secret ? { siteKey, secret } : undefined;
}

export async function verifyTurnstile(t: Turnstile, token: string, ip: string): Promise<boolean> {
  if (!token || token.length > MAX_TOKEN) return false;
  try {
    const body = new URLSearchParams({ secret: t.secret, response: token });
    if (ip !== 'unknown') body.set('remoteip', ip);
    const res = await (t.fetch ?? fetch)(TURNSTILE_VERIFY_URL, { method: 'POST', body });
    if (!res.ok) {
      console.error('turnstile siteverify http', res.status);
      return false;
    }
    const out = (await res.json()) as { success?: boolean; 'error-codes'?: string[]; hostname?: string };
    // Cloudflare's reason codes (e.g. invalid-input-secret = the secret is not this widget's) go to the log, never to the visitor.
    if (out.success !== true) console.error('turnstile refused', (out['error-codes'] ?? []).join(',') || 'no codes', out.hostname ?? '');
    return out.success === true;
  } catch (e) {
    console.error('turnstile check failed', e instanceof Error ? e.message : e);
    return false;
  }
}
