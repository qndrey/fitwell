// A link to a view for people who have no Mini App (WhatsApp). The address carries a pass, signed by us, in the part after the "#": the browser never
// sends that part to a server, so it is not in any log or Referer. The pass says which linked account it is for and until when; it is checked the same
// way as what Telegram signs, and the account must still be connected when it is used, so "unlink" ends it at once.
import { sameDigest } from '../auth/secrets';

export interface ViewPass {
  channel: 'whatsapp';
  /** The account on that channel (the number's digits), as stored on the identity. */
  externalId: string;
}

/** How long a link works. A workout can last a couple of hours; asking for the link again is one message. */
export const VIEW_LINK_TTL_S = 3 * 3600;
/** The key the passes are signed with comes from a secret we already have, tied to this one use, so no new secret is needed. */
const PURPOSE = 'fitwell-view-link-v1';

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function signKey(secret: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const derived = await crypto.subtle.sign('HMAC', base, enc.encode(PURPOSE));
  return crypto.subtle.importKey('raw', derived, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

const sign = async (secret: string, data: string) => b64url(new Uint8Array(await crypto.subtle.sign('HMAC', await signKey(secret), enc.encode(data))));

export async function signViewLink(pass: ViewPass, secret: string, nowMs = Date.now(), ttlS = VIEW_LINK_TTL_S): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ c: pass.channel, x: pass.externalId, e: Math.floor(nowMs / 1000) + ttlS })));
  return `${body}.${await sign(secret, body)}`;
}

/** Who a pass is for, or null when it was not signed by us, was changed, has run out, or is malformed. */
export async function verifyViewLink(token: string, secret: string, nowMs = Date.now()): Promise<ViewPass | null> {
  if (!token || token.length > 512 || !secret) return null;
  const [body, sig, ...rest] = token.split('.');
  if (!body || !sig || rest.length) return null;
  try {
    if (!sameDigest(await sign(secret, body), sig)) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64url(body))) as { c?: unknown; x?: unknown; e?: unknown };
    if (p.c !== 'whatsapp' || typeof p.x !== 'string' || !/^\d{5,20}$/.test(p.x) || typeof p.e !== 'number' || p.e * 1000 < nowMs) return null;
    return { channel: 'whatsapp', externalId: p.x };
  } catch {
    return null;
  }
}

/** The address to send: the page of the view, and the pass after the "#". */
export const withPass = (viewAddress: string, token: string) => `${viewAddress}#link=${token}`;
