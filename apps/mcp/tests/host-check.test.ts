// The app check view: it opens, tries a feature when asked, and sends the results to the chat.
import { expect as pwExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import viewHtml from '../src/ui/generated/hostcheck';
import { closeAll, launch, openView } from './support/viewHost';

beforeAll(launch, 60_000);
afterAll(closeAll);

describe('app check', () => {
  it('tries a feature and sends the results to the chat', async () => {
    const v = await openView(viewHtml, { content: [] }, { width: 320 });
    await v.frame.getByRole('button', { name: 'Try Picture-in-picture' }).click();
    await pwExpect(v.frame.getByText('works', { exact: true })).toBeVisible();
    expect(v.displayRequests).toEqual(['pip']);
    await v.frame.getByRole('button', { name: 'Send results to chat' }).click();
    await expect.poll(() => v.calls.find((c) => c.name === 'ui/message')).toBeTruthy();
    const sent = JSON.stringify(v.calls.find((c) => c.name === 'ui/message')!.args);
    expect(sent).toContain('Picture-in-picture: works');
    expect(sent).toContain('Camera: not tried');
  }, 30_000);
});
