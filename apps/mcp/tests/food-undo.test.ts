import { expect as pwExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import foodHtml from '../src/ui/generated/food';
import { createTestEnv } from './support/env';
import { call, connectAs, signedInUser } from './support/mcp';
import { closeAll, launch, openView } from './support/viewHost';

describe('undoing a logged meal', () => {
  beforeAll(launch, 60_000);
  afterAll(closeAll);

  it('removes only what was just logged, and the view says so', async () => {
    const env = createTestEnv().env;
    const client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
    const log = () => client.callTool({ name: 'log_food', arguments: { items: [{ food_id: 'frida:59', grams: 100 }] } });
    await log();
    const result = await log();
    const entries = async () => ((await call(client, 'get_food_log', {})).data as { entries?: unknown[]; days?: { entries: unknown[] }[] });
    const count = async () => { const d = await entries(); return (d.entries ?? d.days![0]!.entries).length; };
    expect(await count()).toBe(2);

    const ids = (result.structuredContent as { logged: { id: string }[] }).logged.map((e) => e.id);
    const v = await openView(foodHtml, result, { tools: () => ({ content: [{ type: 'text', text: 'ok' }] }) });
    await v.frame.getByRole('button', { name: 'Undo this log' }).click();
    await pwExpect(v.frame.getByRole('heading', { name: 'Removed' })).toBeVisible();
    expect(v.calls).toEqual([{ name: 'remove_logged_food', args: { ids } }]);

    await client.callTool({ name: 'remove_logged_food', arguments: { ids } });
    expect(await count()).toBe(1);
  }, 60_000);
});
