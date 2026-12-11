import { describe, expect, it } from 'vitest';
import { claimInbound, consumeLinkToken, createLinkToken, findIdentity, identitiesOf, INBOX_KEEP_MS, LINK_TOKEN_TTL_MS, linkIdentity, pruneInbox, recordUsage, setNotify, touchInbound, unlinkIdentity, usageOn } from '../src/data/channels';
import { deleteUser } from '../src/data/users';
import { createTestEnv } from './support/env';
import { signedInUser } from './support/mcp';

async function two() {
  const { env } = createTestEnv();
  return { db: env.DB, env, ana: await signedInUser(env, 'ana@example.com'), bo: await signedInUser(env, 'bo@example.com') };
}

describe('linking chat accounts', () => {
  it('links an account and finds the person from it', async () => {
    const { db, ana } = await two();
    const { identity, previousOwner } = await linkIdentity(db, ana.id, 'telegram', '1001', 'Ana', 5_000);
    expect(previousOwner).toBeNull();
    expect(identity).toMatchObject({ userId: ana.id, channel: 'telegram', externalId: '1001', displayName: 'Ana', notify: true, lastInboundAt: 5_000 });
    expect((await findIdentity(db, 'telegram', '1001'))?.userId).toBe(ana.id);
    expect(await findIdentity(db, 'whatsapp', '1001')).toBeNull();
  });

  it('keeps one account per app per person: linking again replaces the old link on either side', async () => {
    const { db, ana, bo } = await two();
    await linkIdentity(db, ana.id, 'telegram', '1001', null);
    // Ana moves to another Telegram account.
    await linkIdentity(db, ana.id, 'telegram', '2002', null);
    expect(await findIdentity(db, 'telegram', '1001')).toBeNull();
    expect((await identitiesOf(db, ana.id)).map((i) => i.externalId)).toEqual(['2002']);
    // Bo takes over Ana's Telegram account: Ana loses it, and the result says who.
    const taken = await linkIdentity(db, bo.id, 'telegram', '2002', null);
    expect(taken.previousOwner).toBe(ana.id);
    expect(await identitiesOf(db, ana.id)).toEqual([]);
  });

  it('lets a person have one account in each app', async () => {
    const { db, ana } = await two();
    await linkIdentity(db, ana.id, 'telegram', '1001', null);
    await linkIdentity(db, ana.id, 'whatsapp', '+4512345678', null);
    expect((await identitiesOf(db, ana.id)).map((i) => i.channel).sort()).toEqual(['telegram', 'whatsapp']);
    expect(await unlinkIdentity(db, ana.id, 'telegram')).toBe(true);
    expect(await unlinkIdentity(db, ana.id, 'telegram')).toBe(false);
  });

  it('tracks the last message and the notification switch', async () => {
    const { db, ana } = await two();
    await linkIdentity(db, ana.id, 'telegram', '1001', null, 1_000);
    await touchInbound(db, 'telegram', '1001', 9_000);
    await setNotify(db, ana.id, 'telegram', false);
    expect(await findIdentity(db, 'telegram', '1001')).toMatchObject({ lastInboundAt: 9_000, notify: false });
  });

  it('goes with the person when the account is deleted', async () => {
    const { db, ana } = await two();
    await linkIdentity(db, ana.id, 'telegram', '1001', null);
    await createLinkToken(db, ana.id, 'whatsapp');
    await recordUsage(db, ana.id, '2026-12-10', { inputTokens: 1, cachedInputTokens: 0, cacheWriteTokens: 0, outputTokens: 1 }, 5);
    await deleteUser(db, ana);
    expect(await findIdentity(db, 'telegram', '1001')).toBeNull();
    expect(await db.prepare('SELECT COUNT(*) AS n FROM link_tokens').first<{ n: number }>('n')).toBe(0);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM coach_usage').first<{ n: number }>('n')).toBe(0);
  });
});

describe('link codes', () => {
  it('work once, for the right app, and are stored only as a hash', async () => {
    const { db, ana } = await two();
    const token = await createLinkToken(db, ana.id, 'telegram', 1_000);
    expect(JSON.stringify(await db.prepare('SELECT * FROM link_tokens').all())).not.toContain(token);
    expect(await consumeLinkToken(db, 'whatsapp', token, 2_000)).toBeNull();
    expect(await consumeLinkToken(db, 'telegram', token, 2_000)).toBe(ana.id);
    expect(await consumeLinkToken(db, 'telegram', token, 3_000)).toBeNull();
  });

  it('expire after 15 minutes', async () => {
    const { db, ana } = await two();
    const token = await createLinkToken(db, ana.id, 'telegram', 0);
    expect(await consumeLinkToken(db, 'telegram', token, LINK_TOKEN_TTL_MS)).toBeNull();
    const fresh = await createLinkToken(db, ana.id, 'telegram', 0);
    expect(await consumeLinkToken(db, 'telegram', fresh, LINK_TOKEN_TTL_MS - 1)).toBe(ana.id);
  });

  it('are replaced by a newer one, and an unknown code opens nothing', async () => {
    const { db, ana } = await two();
    const first = await createLinkToken(db, ana.id, 'telegram', 0);
    const second = await createLinkToken(db, ana.id, 'telegram', 1);
    expect(await consumeLinkToken(db, 'telegram', first, 2)).toBeNull();
    expect(await consumeLinkToken(db, 'telegram', 'nonsense', 2)).toBeNull();
    expect(await consumeLinkToken(db, 'telegram', second, 2)).toBe(ana.id);
  });
});

describe('handled messages', () => {
  it('lets an update through once, per app, and forgets old ones', async () => {
    const { db } = await two();
    expect(await claimInbound(db, 'telegram', '77', 1_000)).toBe(true);
    expect(await claimInbound(db, 'telegram', '77', 1_001)).toBe(false);
    expect(await claimInbound(db, 'whatsapp', '77', 1_002)).toBe(true);
    expect(await pruneInbox(db, 1_002 + INBOX_KEEP_MS + 1)).toBe(2);
    expect(await claimInbound(db, 'telegram', '77', 1_002 + INBOX_KEEP_MS + 2)).toBe(true);
  });
});

describe('usage', () => {
  const u = (input: number, output: number, cached = 0, write = 0) => ({ inputTokens: input, cachedInputTokens: cached, cacheWriteTokens: write, outputTokens: output });

  it('adds up a day, counts cache writes as input, and keeps days apart', async () => {
    const { db, ana, bo } = await two();
    await recordUsage(db, ana.id, '2026-12-10', u(100, 20, 3000, 500), 4_000);
    await recordUsage(db, ana.id, '2026-12-10', u(50, 10, 3500), 2_000);
    await recordUsage(db, ana.id, '2026-12-11', u(1, 1), 1);
    expect(await usageOn(db, ana.id, '2026-12-10')).toEqual({ messages: 2, inputTokens: 650, cachedTokens: 6500, outputTokens: 30, costMicros: 6_000 });
    expect((await usageOn(db, ana.id, '2026-12-11')).messages).toBe(1);
    expect(await usageOn(db, bo.id, '2026-12-10')).toEqual({ messages: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costMicros: 0 });
  });

  it('counts tokens but no money for a model without a known price', async () => {
    const { db, ana } = await two();
    await recordUsage(db, ana.id, '2026-12-10', u(10, 5), null);
    expect(await usageOn(db, ana.id, '2026-12-10')).toMatchObject({ messages: 1, inputTokens: 10, costMicros: 0 });
  });
});
