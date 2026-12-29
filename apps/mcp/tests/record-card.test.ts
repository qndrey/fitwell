// "Share it" on the finish card: the new best as a picture for a Story. Drawn in the view, sharp when the server's large pictures can be read, complete without them.
import type { Client } from '@modelcontextprotocol/client';
import { existsSync, writeFileSync } from 'node:fs';
import { expect as pwExpect } from 'playwright/test';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import art from '../src/ui/generated/shareArt';
import { IN_A_SET, liftedAs } from '../ui/shared/liftedAs';
import { describeRecord, recordCardText, recordDefaults } from '../ui/shared/recordCardText';
import { createTestEnv } from './support/env';
import { connectAs, signedInUser } from './support/mcp';
import { cardsOf, closed, closeBrowser, closeOpened, ex, launchBrowser, openView, plan, type HostOptions } from './support/workoutHost';

const card = { weightKg: 105, like: liftedAs(105)!, exercise: 'Barbell Squat', reps: 5 };

describe('the words on the picture', () => {
  it('are the weight, what it is like, and the exercise and Fitwell unless they are turned off', () => {
    expect(recordCardText(card, recordDefaults())).toEqual({ label: 'New best', big: '105 kg', says: 'That’s about one panda.', foot: 'Barbell Squat, 5 reps · Fitwell' });
    expect(recordCardText({ ...card, reps: 1, weightKg: 102.5 }, { ...recordDefaults(), showBrand: false })).toMatchObject({ big: '102.5 kg', foot: 'Barbell Squat, 1 rep' });
    expect(recordCardText({ ...card, weightKg: 41.25 }, { ...recordDefaults(), showBrand: false, showExercise: false })).toMatchObject({ big: '41.25 kg', foot: null });
    expect(describeRecord(recordCardText(card, recordDefaults()))).toBe('New best: 105 kg. That’s about one panda. Barbell Squat, 5 reps · Fitwell.');
  });
});

describe('the large pictures', () => {
  let client: Client;
  beforeAll(async () => {
    const env = createTestEnv().env;
    client = await connectAs(env, await signedInUser(env, 'ana@example.com'));
  });

  it('there is one for everything a card can show, and the server hands out one at a time', async () => {
    for (const name of ['hold', 'tape', 'gym-light', 'gym-dark', ...IN_A_SET.map((t) => `o-${t.key}`)]) {
      const c = (await client.readResource({ uri: `fitwell://share-art/${name}` })).contents[0] as { mimeType?: string; blob: string };
      expect(c.mimeType).toBe('image/webp');
      expect(Buffer.from(c.blob, 'base64').subarray(8, 12).toString(), name).toBe('WEBP');
      expect(c.blob.length, name).toBeLessThan(80_000);
    }
  });

  it('nothing else can be read that way, and they are not listed as something to open', async () => {
    for (const name of ['nothing', 'constructor', '..%2Fserver']) await expect(client.readResource({ uri: `fitwell://share-art/${name}` })).rejects.toThrow();
    expect((await client.listResources()).resources.map((r) => r.uri).filter((u) => u.startsWith('fitwell://share-art'))).toEqual([]);
  });
});

describe('Share it, on the finish card', () => {
  beforeAll(launchBrowser);
  afterAll(closeBrowser);
  afterEach(closeOpened);

  const RECORD = 'new best estimated 1RM: 102.1 kg (was 96.3)';
  const finished = async (weight: number, o: HostOptions = {}) => {
    const v = await openView(plan([ex('Barbell Squat', [closed('1', { reps: 5, weightKg: weight })])], [], { finished: true }), {
      tools: (tool) => (tool === 'finish_workout' ? { content: [{ type: 'text', text: 'Finished.' }], structuredContent: { minutes: 34, volumeKg: 525, exercises: [{ name: 'Barbell Squat', done: `1×5 @ ${weight} kg`, personalRecord: RECORD }] } } : undefined),
      ...o,
    });
    const first = cardsOf(v).first();
    await pwExpect(first.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    return { v, first, canvas: first.locator('canvas.card-canvas') };
  };
  const asked: string[] = [];
  const resources = (uri: string) => {
    asked.push(uri.split('/').pop()!);
    return { uri, mimeType: 'image/webp', blob: art[uri.split('/').pop()!]! };
  };

  it('opens a picture in Story size and closes it again; the choices are on it and survive a redraw of the card', async () => {
    const { first, canvas } = await finished(105);
    await pwExpect(canvas).toHaveCount(0);
    await first.getByRole('button', { name: 'Share it' }).click();
    await pwExpect(canvas).toHaveAttribute('aria-label', 'Picture preview: New best: 105 kg. That’s about one panda. Barbell Squat, 5 reps · Fitwell.');
    expect(await canvas.evaluate((c) => [(c as unknown as { width: number }).width, (c as unknown as { height: number }).height])).toEqual([1080, 1920]);
    await first.getByRole('checkbox', { name: 'Exercise' }).uncheck();
    await first.getByRole('button', { name: 'Night' }).click();
    await first.getByRole('button', { name: 'Close' }).click();
    await pwExpect(canvas).toHaveCount(0);
    await first.getByRole('button', { name: 'Share it' }).click();
    await pwExpect(canvas).toHaveAttribute('aria-label', 'Picture preview: New best: 105 kg. That’s about one panda. Fitwell.');
    await pwExpect(first.getByRole('button', { name: 'Night' })).toHaveAttribute('aria-pressed', 'true');
  }, 40_000);

  it('asks the server only for what this card shows, and only once it is opened', async () => {
    asked.length = 0;
    const { first, canvas } = await finished(105, { resources });
    expect(asked).toEqual([]);
    await first.getByRole('button', { name: 'Share it' }).click();
    await pwExpect(canvas).toBeVisible();
    await expect.poll(() => [...asked].sort()).toEqual(['gym-light', 'hold', 'o-panda']);
    await first.getByRole('button', { name: 'Night' }).click();
    await expect.poll(() => [...asked].sort()).toEqual(['gym-dark', 'gym-light', 'hold', 'o-panda']);
    await first.getByRole('button', { name: 'Day' }).click();
    expect(asked).toHaveLength(4);
  }, 40_000);

  it('draws the person and the panda also where the chat does not let a view read from the server', async () => {
    const { v, first, canvas } = await finished(105);
    await first.getByRole('button', { name: 'Share it' }).click();
    // The panda stands on the board above the middle: black and white there, not only the wall.
    await expect
      .poll(() =>
        canvas.evaluate((c) => {
          const px = (c as unknown as { getContext(t: string): { getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray } } }).getContext('2d').getImageData(480, 780, 200, 230).data;
          let dark = 0;
          for (let i = 0; i < px.length; i += 4) if (px[i]! < 60 && px[i + 1]! < 60) dark++;
          return dark;
        }),
      )
      .toBeGreaterThan(2000);
    expect(v.calls.map((c) => c.name)).not.toContain('ui/download-file');
  }, 40_000);

  it('has no button without a comparison to show', async () => {
    const { first } = await finished(132.5);
    await pwExpect(first.getByRole('button', { name: 'Share it' })).toHaveCount(0);
  }, 40_000);
});

// Look at the real pictures: CARDS_OUT=<folder> npx vitest run tests/record-card.test.ts
const OUT = process.env.CARDS_OUT;
describe.runIf(OUT && existsSync(OUT))('pictures to look at', () => {
  beforeAll(launchBrowser);
  afterAll(closeBrowser);
  it('one per kind of load', async () => {
    for (const [weight, night, large] of [[105, false, true], [105, true, true], [105, false, false], [225, false, true], [185, true, true], [152.5, false, true], [47.5, false, true], [72.5, true, true]] as const) {
      const v = await openView(plan([ex(weight === 152.5 ? 'Barbell Bench Press - Medium Grip' : 'Barbell Squat', [closed('1', { reps: 5, weightKg: weight })])], [], { finished: true }), {
        tools: (tool) => (tool === 'finish_workout' ? { content: [{ type: 'text', text: 'x' }], structuredContent: { minutes: 34, volumeKg: 525, exercises: [{ name: 'Barbell Squat', done: 'x', personalRecord: 'new best estimated 1RM: 102.1 kg (was 96.3)' }] } } : undefined),
        ...(large && { resources: (uri: string) => ({ uri, mimeType: 'image/webp', blob: art[uri.split('/').pop()!]! }) }),
      });
      const first = cardsOf(v).first();
      const share = first.getByRole('button', { name: 'Share it' });
      await first.getByRole('heading', { name: 'Workout finished' }).waitFor();
      if (!(await share.count())) { console.log('nothing like', weight); continue; }
      await share.click();
      if (night) await first.getByRole('button', { name: 'Night' }).click();
      await v.page.waitForTimeout(900);
      const url = await first.locator('canvas.card-canvas').evaluate((c) => (c as unknown as { toDataURL(t: string): string }).toDataURL('image/png'));
      writeFileSync(`${OUT}/${weight}-${night ? 'night' : 'day'}${large ? '' : '-small'}.png`, Buffer.from(url.split(',')[1]!, 'base64'));
      if (weight === 105 && !night && large) await v.page.screenshot({ path: `${OUT}/finish.png` });
      await closeOpened();
    }
  }, 90_000);
});
