// The finished report (the first card, once the workout is finished): only what is worth reading, the muscles as a ranked list with an upright figure beside it,
// one line on what is next and a link to ask for the next workout. The built view runs in a real Chromium inside an
// iframe and the test page plays the MCP Apps host (tests/support/workoutHost.ts).
import { expect as pwExpect } from 'playwright/test';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cardsOf, closed, closeBrowser, closeOpened, ex, launchBrowser, openView, plan } from './support/workoutHost';

beforeAll(launchBrowser);
afterAll(closeBrowser);
afterEach(closeOpened);

const NEXT = { recover: ['chest', 'triceps'], due: ['hamstrings'], weekSessions: 3 };
const summary = (extra: Record<string, unknown> = {}) => (tool: string): Record<string, unknown> | undefined =>
  tool === 'finish_workout'
    ? { content: [{ type: 'text', text: 'Finished.' }], structuredContent: { minutes: 52, volumeKg: 9420, exercises: [{ name: 'Bench Press', done: '3×8 @ 80 kg', notes: 'Felt heavy' }], ...extra } }
    : undefined;
const PUSH = [
  { muscle: 'chest', sets: 7.5 },
  { muscle: 'triceps', sets: 5 },
  { muscle: 'shoulders', sets: 4.5 },
  { muscle: 'biceps', sets: 1 },
  { muscle: 'forearms', sets: 0.5 },
  { muscle: 'abdominals', sets: 0.5 },
];
const finished = () => plan([ex('Bench Press', [closed('1'), closed('2')], { notes: 'Felt heavy' })], [], { finished: true });
const report = async (extra: Record<string, unknown> = {}, o: Parameters<typeof openView>[1] = {}) => {
  const v = await openView(finished(), { tools: summary(extra), ...o });
  const card = cardsOf(v).first();
  await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
  await pwExpect(card).not.toContainText('Loading the summary…');
  return { v, card };
};
const rows = (card: ReturnType<typeof cardsOf>) => card.locator('.report-list li');

describe('the muscles of the report', () => {
  it('lists the top four muscles with their sets, and the rest behind "+2 more"', async () => {
    const { card } = await report({ muscles: PUSH, next: NEXT });
    await pwExpect(rows(card)).toHaveCount(4);
    await pwExpect(rows(card).nth(0)).toContainText('Chest');
    await pwExpect(rows(card).nth(0)).toContainText('7.5');
    await pwExpect(rows(card).nth(3)).toContainText('Biceps');
    await pwExpect(card.getByRole('button', { name: '+2 more' })).toBeVisible();
    await card.getByRole('button', { name: '+2 more' }).click();
    await pwExpect(rows(card)).toHaveCount(6);
    await pwExpect(card.getByRole('button', { name: 'Show less' })).toBeVisible();
    await card.getByRole('button', { name: 'Show less' }).click();
    await pwExpect(rows(card)).toHaveCount(4);
  });

  it('has no chips, no zero muscles and no permanent rule text: one small line says how sets are counted', async () => {
    const { card } = await report({ muscles: PUSH, next: NEXT });
    await pwExpect(card.locator('.heat, .heatmap, .region')).toHaveCount(0);
    await pwExpect(card).not.toContainText('Muscles trained');
    await pwExpect(card).not.toContainText('Quads');
    await pwExpect(card).toContainText('Helping muscles count half.');
  });

  it('shows the figure from the front and the back beside the list for three or more muscles, with nothing to drag or press', async () => {
    const { v, card } = await report({ muscles: PUSH, next: NEXT });
    const canvas = card.locator('.figure canvas');
    await pwExpect(canvas).toBeVisible();
    await expect.poll(() => v.inView(() => (globalThis as unknown as { fitwellMotion: { bodyReady(): boolean } }).fitwellMotion.bodyReady())).toBe(true);
    const box = (await canvas.boundingBox())!;
    expect(box.width / box.height).toBeGreaterThan(0.78);
    expect(box.width / box.height).toBeLessThan(0.9);
    expect(box.width).toBeLessThan(220);
    await pwExpect(canvas).toHaveAttribute('aria-label', 'Muscles worked in this workout, from the front and the back');
    await pwExpect(canvas).toHaveAttribute('tabindex', '-1');
    await pwExpect(card.locator('.figure').getByText('Drag to turn')).toBeHidden();
    // Nothing to press on the figure: not the guide's controls, no Front / Back.
    await pwExpect(card.locator('.motion-controls')).toBeHidden();
    await pwExpect(card.locator('.figure button:visible')).toHaveCount(0);
    await pwExpect(card.getByRole('button', { name: /^(Front|Back)$/ })).toHaveCount(0);
  });

  it('draws a body in each half of the picture, and dragging changes nothing', async () => {
    const { v, card } = await report({ muscles: PUSH });
    const canvas = card.locator('.figure canvas');
    await pwExpect(canvas).toBeVisible();
    await expect.poll(() => v.inView(() => (globalThis as unknown as { fitwellMotion: { bodyReady(): boolean } }).fitwellMotion.bodyReady())).toBe(true);
    // How much of each half is the worked colour: the front shows the chest, the back only the triceps and shoulders.
    const halves = async () => {
      const png = (await canvas.screenshot()).toString('base64');
      // A string, because the page's own names (Image, document) are not known to the tests' types.
      return v.page.evaluate<number[]>(`(async () => {
        const img = new Image();
        img.src = 'data:image/png;base64,${png}';
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d');
        g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        const found = [0, 0];
        for (let i = 0; i < px.length; i += 4) if (px[i] - px[i + 2] > 90) found[(i / 4) % c.width < c.width / 2 ? 0 : 1]++;
        return found.map((n) => n / (c.width * c.height));
      })()`);
    };
    const before = await halves();
    expect(before[0]).toBeGreaterThan(0.005);
    expect(before[1]).toBeGreaterThan(0.001);
    expect(before[0]).toBeGreaterThan(before[1]!);
    const box = (await canvas.boundingBox())!;
    await v.page.mouse.move(box.x + 8, box.y + box.height / 2);
    await v.page.mouse.down();
    await v.page.mouse.move(box.x + 100, box.y + box.height / 2, { steps: 5 });
    await v.page.mouse.up();
    expect(await halves()).toEqual(before);
  });

  it('leaves the figure out for fewer than three muscles, and shows the list alone', async () => {
    const { card } = await report({ muscles: [{ muscle: 'chest', sets: 4 }, { muscle: 'triceps', sets: 2 }] });
    await pwExpect(rows(card)).toHaveCount(2);
    await pwExpect(card.locator('.figure')).toHaveCount(0);
    await pwExpect(card.getByRole('button', { name: /more$/ })).toHaveCount(0);
  });

  it('has no muscle section at all for a workout without muscles (cardio only)', async () => {
    const { card } = await report({ muscles: [] });
    await pwExpect(card).not.toContainText('Muscles worked');
    await pwExpect(card.locator('.report')).toHaveCount(0);
  });

  it('keeps the list, with the figure left out, when the browser has no WebGL', async () => {
    const v = await openView(finished(), {
      tools: summary({ muscles: PUSH }),
      noWebGL: true,
    });
    const card = cardsOf(v).first();
    await pwExpect(rows(card)).toHaveCount(4);
    await pwExpect(card.locator('.figure')).toHaveCount(0);
  });
});

describe('the rest of the report', () => {
  it('drops what is not needed: no "No new bests", no echoed notes, no weekly count, no "about 48 hours", no "Sent to agent"', async () => {
    const { v, card } = await report({ muscles: PUSH, next: NEXT });
    await pwExpect(card).not.toContainText('No new bests');
    await pwExpect(card).not.toContainText('Felt heavy');
    await pwExpect(card).not.toContainText('strength session');
    await pwExpect(card).not.toContainText('48 hours');
    await pwExpect(card).not.toContainText("What's next");
    await pwExpect(card).not.toContainText('Sent to agent');
    expect(v.messages).toHaveLength(0); // an opened old report tells Claude nothing
  });

  it('says what is next in one line, with a link to ask for the next workout, and only Send to agent in the dock', async () => {
    const { v, card } = await report({ muscles: PUSH, next: NEXT });
    await pwExpect(card.locator('.next-line')).toHaveText('Worked hardest: chest and triceps. Due next: hamstrings.');
    await pwExpect(card.locator('.dock')).toHaveText('Send to agent');
    const link = card.getByRole('button', { name: 'Plan my next workout' });
    await pwExpect(link).toBeVisible();
    await link.click();
    await expect.poll(() => v.messages.length).toBe(1);
    expect(v.messages[0]).toBe('Plan my next workout. I just worked chest and triceps hard. Due next: hamstrings.');
  });

  it('says nothing about next when there is nothing to say, and the link stays', async () => {
    const { card } = await report({ muscles: PUSH, next: { recover: [], due: [], weekSessions: 1 } });
    await pwExpect(card.locator('.next-line')).toHaveCount(0);
    await pwExpect(card.getByRole('button', { name: 'Plan my next workout' })).toBeVisible();
  });
});

describe('on a host with no chat behind it (the Telegram Mini App)', () => {
  const NO_CHAT = { hostContext: { fitwellChat: false } };

  it('leaves out the link that asks for the next workout, and tells no one the finished workout', async () => {
    const { v, card } = await report({ muscles: PUSH, next: NEXT }, NO_CHAT);
    await pwExpect(card.locator('.next-line')).toBeVisible();
    await pwExpect(card.getByRole('button', { name: 'Plan my next workout' })).toHaveCount(0);
    await pwExpect(card.locator('.dock')).toHaveCount(0);
    expect(v.messages).toHaveLength(0);
  });

  it('says to change the plan in Claude or ChatGPT instead of asking your agent, and keeps the chat link on every other host', async () => {
    const v = await openView(plan([ex('Bench Press', [closed('1'), closed('2')])]), NO_CHAT);
    await v.frame.getByRole('button', { name: 'Edit workout' }).click();
    await pwExpect(cardsOf(v).first()).toContainText('To change the plan, use Fitwell in Claude or ChatGPT.');
    await pwExpect(cardsOf(v).first()).not.toContainText('Ask your agent');
    const normal = await openView(plan([ex('Bench Press', [closed('1'), closed('2')])]));
    await normal.frame.getByRole('button', { name: 'Edit workout' }).click();
    await pwExpect(cardsOf(normal).first()).toContainText('Ask your agent to change the plan.');
  });
});

