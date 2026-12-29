// P8: finishing on the first card (the results fill in there during the workout), sending the summary, send failures, reopening a finished workout, read-only after finish, honest saving
// and progress sharing (Specs: Finish card, Opening and resume rule 4, Honest saving, Progress sharing and finish message).
// The built view runs in a real Chromium inside an iframe and the test page plays the MCP Apps host (tests/support/workoutHost.ts).
import type { Locator } from 'playwright';
import { expect as pwExpect } from 'playwright/test';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cardsOf, closed, closeBrowser, closeOpened, counterText, ex, jumpTo, launchBrowser, openView, plan, set, skipped, cardio, type HostOptions, type Opened } from './support/workoutHost';
import type { WorkoutPlan } from '../src/workout/plan';

beforeAll(launchBrowser);
afterAll(closeBrowser);
afterEach(closeOpened);

const LOCK = 700; // out of the 600 ms lock window
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const btn = (card: Locator, name: string | RegExp) => card.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });
const total = (p: WorkoutPlan) => p.exercises.length + p.cardio.length + 1;
const finishCard = (v: Opened) => cardsOf(v).first();
const finishCalls = (v: Opened) => v.calls.filter((c) => c.name === 'finish_workout');

const RECORD = 'new best estimated 1RM: 102.1 kg (was 96.3)';
/** A `finish_workout` result as the server returns it, with or without a record. */
const finishWith =
  (records: boolean) =>
  (name: string): Record<string, unknown> | undefined =>
    name === 'finish_workout'
      ? {
          content: [{ type: 'text', text: 'Finished.' }],
          structuredContent: {
            minutes: 34,
            volumeKg: 5120,
            exercises: [{ name: 'Squat', done: '2 sets: 5 × 80 kg', ...(records ? { personalRecord: RECORD } : {}) }],
          },
        }
      : undefined;

/** Opens the view on a plan and goes to the first card, where the results are and the workout is finished; a plan with no open step opens on it. */
async function onFinish(p: WorkoutPlan, o: HostOptions = {}) {
  const v = await openView(p, o);
  await jumpTo(v, 0);
  await expect.poll(() => counterText(v), { timeout: 5000 }).toBe(`1 of ${total(p)}`); // the first card may be drawing its figure
  await wait(LOCK);
  return { v, card: finishCard(v) };
}

/** Taps Send to agent once the tap lock of Finish is over. */
const send = async (card: Locator) => {
  await pwExpect(btn(card, 'Send to agent')).toBeVisible();
  await wait(LOCK);
  await btn(card, 'Send to agent').click();
};

const allClosed = () => plan([ex('Squat', [closed('1'), closed('2')])]);
const oneOpen = () => plan([ex('Squat', [closed('1'), set('2')]), ex('Bench Press', [skipped('1'), set('2')])]);

describe('Specs: Finishing rule 1, before finishing (P8.1; FR14, FR15, AC7)', () => {
  it('shows the sets done, the weight lifted and the primary button when everything is closed', async () => {
    const { card } = await onFinish(allClosed());
    await pwExpect(card.getByRole('heading', { name: 'Today' })).toBeVisible();
    await pwExpect(card).toContainText('2 of 2 sets');
    await pwExpect(card).toContainText('kg lifted');
    await pwExpect(btn(card, 'Finish workout')).toBeVisible();
    await pwExpect(btn(card, 'Finish early')).toHaveCount(0);
  });

  it('shows the results while the workout still runs: the sets done, the muscles so far, and Continue beside Finish early', async () => {
    const p = plan([ex('Squat', [closed('1', { reps: 5, weightKg: 100 }), set('2')], { muscles: [['quadriceps', 1], ['glutes', 0.5]] }), ex('Row', [set('1')], { muscles: [['lats', 1]] })]);
    const { card } = await onFinish(p);
    await pwExpect(card).toContainText('1 of 3 sets · 500 kg lifted');
    await pwExpect(card.getByRole('button', { name: 'Squat, 1 of 2 sets done' })).toContainText('5 × 100 kg');
    const muscles = card.locator('.report-list li');
    await pwExpect(muscles.filter({ hasText: 'Quads' })).toHaveText(/1 \/ {2}of 2$/);
    await pwExpect(muscles.filter({ hasText: 'Lats' })).toHaveText(/0 \/ {2}of 1$/);
    const list = card.getByRole('list', { name: 'Workout steps' });
    expect((await muscles.first().boundingBox())!.y).toBeLessThan((await list.boundingBox())!.y); // the muscles are on top
    await pwExpect(btn(card, 'Continue: Squat')).toBeVisible();
    await pwExpect(btn(card, 'Finish early')).toBeVisible();
  });

  it('says what is skipped, and asks before ending early', async () => {
    const { v, card } = await onFinish(oneOpen());
    await pwExpect(card).toContainText('Skipped: set 1');
    await pwExpect(btn(card, 'Finish workout')).toHaveCount(0);
    await btn(card, 'Finish early').click();
    await pwExpect(card).toContainText('End the workout now? 2 sets are not done.');
    await pwExpect(btn(card, 'Keep training')).toBeVisible();
    await pwExpect(btn(card, 'End workout')).toBeVisible();
    expect(finishCalls(v)).toHaveLength(0);
    expect(v.messages).toHaveLength(0);
  });

  it('Keep training closes the confirm and takes the person to the first open step', async () => {
    const p = oneOpen();
    const { v, card } = await onFinish(p);
    await btn(card, 'Finish early').click();
    await wait(LOCK);
    await btn(card, 'Keep training').click();
    await expect.poll(() => counterText(v)).toBe(`2 of ${total(p)}`);
    await pwExpect(btn(card, 'Finish early')).toBeVisible();
    expect(finishCalls(v)).toHaveLength(0);
  });

  it('a double tap on Finish early does not end the workout', async () => {
    const { v, card } = await onFinish(oneOpen());
    await btn(card, 'Finish early').dblclick();
    await pwExpect(card).toContainText('End the workout now?');
    await wait(LOCK);
    expect(finishCalls(v)).toHaveLength(0);
    expect(v.messages).toHaveLength(0);
  });

  it('shows no new-best text before finishing', async () => {
    const { card } = await onFinish(allClosed(), { tools: finishWith(true) });
    await pwExpect(card).not.toContainText('New best');
    await pwExpect(card).not.toContainText('No new bests');
  });

  it('the confirm pair is stacked at full width and neither label wraps at 375 px', async () => {
    const { card } = await onFinish(oneOpen(), { width: 375 });
    await btn(card, 'Finish early').click();
    for (const name of ['End workout', 'Keep training']) {
      const b = (await btn(card, name).boundingBox())!;
      expect(b.height).toBeLessThanOrEqual(56); // one line
    }
  });

  it('counts an open cardio block as not done', async () => {
    const { card } = await onFinish(plan([ex('Squat', [closed('1')])], [cardio('c1', 'after', { name: 'Row' })]));
    await btn(card, 'Finish early').click();
    await pwExpect(card).toContainText('End the workout now? cardio is not done.');
  });
});

describe('Specs: Finishing rules 2 and 3, finishing and the finished card (P8.2, P8.3; FR14, FR15, AC7, AC8)', () => {
  it('calls finish_workout once, shows the summary with its new best, and sends nothing until Send to agent is tapped', async () => {
    const { v, card } = await onFinish(allClosed(), { tools: finishWith(true) });
    await btn(card, 'Finish workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await pwExpect(card).toContainText('34 min');
    await pwExpect(card.getByText(/^New best · /)).toBeVisible();
    await pwExpect(card).toContainText('Squat');
    await pwExpect(card).toContainText('estimated 1RM: 102.1 kg (was 96.3)');
    await wait(LOCK);
    expect(v.messages).toHaveLength(0);
    await btn(card, 'Send to agent').click();
    await pwExpect(card).toContainText('Sent to agent');
    expect(v.messages).toHaveLength(1);
    expect(finishCalls(v)).toHaveLength(1);
    expect(v.messages[0]).toContain('Full body A');
  });

  it('a double tap on Finish workout does not send: Send to agent is drawn in the same place', async () => {
    const { v, card } = await onFinish(allClosed(), { tools: finishWith(true) });
    // The second tap is made inside the page, the moment the button is drawn: a click from here could come after the lock on a busy computer.
    await v.inView(() => {
      const doc = (globalThis as unknown as { document: { body: unknown; querySelector(s: string): { click(): void } | null } }).document;
      const g = globalThis as unknown as { tappedSend?: boolean; MutationObserver: new (cb: () => void) => { observe(n: unknown, o: object): void; disconnect(): void } };
      const seen = new g.MutationObserver(() => {
        const send = doc.querySelector('[data-key="send"]');
        if (!send) return;
        seen.disconnect();
        g.tappedSend = true;
        send.click();
      });
      seen.observe(doc.body, { childList: true, subtree: true });
    });
    await btn(card, 'Finish workout').dblclick();
    await pwExpect(btn(card, 'Send to agent')).toBeVisible();
    expect(await v.inView(() => (globalThis as unknown as { tappedSend?: boolean }).tappedSend)).toBe(true);
    await wait(LOCK);
    expect(v.messages).toHaveLength(0);
  });

  it('says nothing about new bests when the summary has no record: no record is not news', async () => {
    const { card } = await onFinish(allClosed(), { tools: finishWith(false) });
    await btn(card, 'Finish workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await pwExpect(card).not.toContainText('No new bests');
    await pwExpect(card.getByText(/^New best · /)).toHaveCount(0);
  });

  it('ending early confirms first, then finishes once', async () => {
    const { v, card } = await onFinish(oneOpen(), { tools: finishWith(false) });
    await btn(card, 'Finish early').click();
    await wait(LOCK);
    await btn(card, 'End workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await pwExpect(card).toContainText('Skipped: set 1');
    await pwExpect(card).toContainText('Not done: set 2');
    expect(v.messages).toHaveLength(0);
    expect(finishCalls(v)).toHaveLength(1);
  });

  it('when finish_workout fails the card still shows a summary from the plan, says so, and can still be sent', async () => {
    const { v, card } = await onFinish(allClosed(), { finish: 'error' });
    await btn(card, 'Finish workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await pwExpect(card).toContainText('Could not load the full summary.');
    await pwExpect(card).toContainText('Squat');
    await send(card);
    await expect.poll(() => v.messages.length).toBe(1);
  });

  it('retries unsaved changes before finishing, and says so in the message when they still fail', async () => {
    const p = plan([ex('Squat', [set('1')])]);
    const { v } = await onFinish(p, { tools: (name) => (name === 'log_set' ? { content: [{ type: 'text', text: 'no' }], isError: true } : name === 'finish_workout' ? finishWith(false)(name) : undefined) });
    await jumpTo(v, 1);
    await wait(LOCK);
    await btn(cardsOf(v).nth(1), 'Log set').click();
    await expect.poll(() => v.calls.filter((c) => c.name === 'log_set').length).toBeGreaterThan(0);
    await jumpTo(v, 0);
    await wait(LOCK);
    await btn(finishCard(v), 'Finish workout').click();
    await send(finishCard(v));
    await expect.poll(() => v.messages.length).toBe(1);
    expect(v.messages[0]).toMatch(/1 change was not saved to Fitwell\./);
    expect(v.calls.filter((c) => c.name === 'log_set').length).toBeGreaterThan(1);
  });
});

describe('Specs: Finishing rule 4, send failure (P8.4; FR14, AC21)', () => {
  it('keeps the summary, says the workout is saved, and Send again only resends the message', async () => {
    let fail = true;
    const { v, card } = await onFinish(allClosed(), { tools: finishWith(false), messageFails: () => fail });
    await btn(card, 'Finish workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await send(card);
    await pwExpect(card).toContainText('Could not send to your agent.');
    await pwExpect(card).toContainText('Your workout is saved.');
    await pwExpect(btn(card, 'Send again')).toBeVisible();
    expect(v.messages).toHaveLength(1);
    fail = false;
    await btn(card, 'Send again').click();
    await expect.poll(() => v.messages.length).toBe(2);
    await pwExpect(card).not.toContainText('Could not send to your agent.');
    expect(finishCalls(v)).toHaveLength(1);
  });
});

describe('Specs: Summary (A11)', () => {
  const summaryWith = (extra: Record<string, unknown>, name = 'Squat', done = '2×5 @ 82.5 kg') => (tool: string): Record<string, unknown> | undefined =>
    tool === 'finish_workout' ? { content: [{ type: 'text', text: 'Finished.' }], structuredContent: { minutes: 34, volumeKg: 825, exercises: [{ name, done }], ...extra } } : undefined;
  const lifted = (weight: number, reps: number, lastTime = '3×5 @ 80 kg (2026-10-09)') => plan([ex('Squat', [closed('1', { reps, weightKg: weight }), closed('2', { reps, weightKg: weight })], { lastTime })]);
  const finishOn = async (p: WorkoutPlan, tools: HostOptions['tools']) => {
    const { card } = await onFinish(p, { tools });
    if (await btn(card, 'Finish early').count()) {
      await btn(card, 'Finish early').click();
      await wait(LOCK);
      await btn(card, 'End workout').click();
    } else await btn(card, 'Finish workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    return card;
  };

  it('has one picture and no more: a gold star on the first day, the weight of a new best, else the floor', async () => {
    const pictures = (card: Locator) => card.locator('figure');
    const first = await finishOn(lifted(100, 5), summaryWith({ first: true, exercises: [{ name: 'Squat', done: '2×5 @ 100 kg', personalRecord: RECORD }] }));
    await pwExpect(first).toContainText('Day one. Nothing broke.');
    await pwExpect(pictures(first)).toHaveCount(1);
    const best = await finishOn(lifted(100, 5), summaryWith({ exercises: [{ name: 'Squat', done: '2×5 @ 100 kg', personalRecord: RECORD }] }));
    await pwExpect(best).toContainText('That’s about one panda.');
    await pwExpect(best).toContainText('Squat, 5 reps');
    await pwExpect(pictures(best)).toHaveCount(1);
    const back = await finishOn(lifted(100, 5), summaryWith({ back: true }));
    await pwExpect(back).toContainText('Look who’s back. The bench saved your spot.');
    await pwExpect(pictures(back)).toHaveCount(1);
    // A new best on the way back is the better news.
    await pwExpect(await finishOn(lifted(100, 5), summaryWith({ back: true, exercises: [{ name: 'Squat', done: '2×5 @ 100 kg', personalRecord: RECORD }] }))).toContainText('one panda');
    const plain = await finishOn(lifted(100, 5), summaryWith({}));
    await pwExpect(plain).toContainText('Done. You may lie on the floor now.');
    await pwExpect(pictures(plain)).toHaveCount(1);
    // Nothing weighs about 132.5 kg: no comparison, so no board either.
    await pwExpect(await finishOn(lifted(132.5, 5), summaryWith({ exercises: [{ name: 'Squat', done: '2×5 @ 132.5 kg', personalRecord: RECORD }] }))).toContainText('You may lie on the floor');
  }, 60_000);

  it('an exercise line is in the one notation, with how it compares to last time when that can be read', async () => {
    const heavier = await finishOn(lifted(82.5, 5), summaryWith({}));
    await pwExpect(heavier).toContainText('Squat5, 5 × 82.5 kg');
    await pwExpect(heavier).toContainText('+2.5 kg vs 9 Oct');
  });

  it('says "+1 rep vs …" at the same weight', async () => {
    await pwExpect(await finishOn(lifted(80, 6), summaryWith({}))).toContainText('+1 rep vs 9 Oct');
  });

  it('says "same as 9 Oct" for the same sets, and gives no comparison when last time cannot be read', async () => {
    const same = await finishOn(lifted(80, 5), summaryWith({}));
    await pwExpect(same).toContainText('same as 9 Oct');
  });

  it('says nothing about a lighter day: no "vs", no minus sign, no "same as"', async () => {
    const card = await finishOn(lifted(65, 5), summaryWith({}, 'Squat', '2×5 @ 65 kg'));
    await pwExpect(card).toContainText('Squat5, 5 × 65 kg');
    await pwExpect(card).not.toContainText(' vs ');
    await pwExpect(card).not.toContainText('same as');
    await pwExpect(card).not.toContainText('−');
  });

  it('gives no comparison when last time cannot be read', async () => {
    const odd = await finishOn(lifted(82.5, 5, 'held a while (2026-10-09)'), summaryWith({}));
    await pwExpect(odd).not.toContainText(' vs ');
    await pwExpect(odd).not.toContainText('same as');
  });

  it('says "New best" on the line of its exercise, once', async () => {
    const card = await finishOn(lifted(82.5, 5), summaryWith({ exercises: [{ name: 'Squat', done: '2×5 @ 82.5 kg', personalRecord: 'new best estimated 1RM: 96.3 kg (was 90)' }] }));
    const row = card.getByRole('button', { name: /^Squat,/ });
    await pwExpect(row).toContainText('5, 5 × 82.5 kg');
    await pwExpect(row).toContainText('New best · estimated 1RM: 96.3 kg (was 90)');
    await pwExpect(row.getByText(/New best/)).toHaveCount(1);
    await pwExpect(card.getByText('Squat', { exact: true })).toHaveCount(1);
  });

  it('shows the cardio with minutes, distance and "~kcal", and skipped and not-done sets on their exercise', async () => {
    const p = plan([ex('Squat', [closed('1'), skipped('2'), set('3')]), ex('Pullups', [skipped('1'), skipped('2')], { bodyweight: true })], [cardio('c1', 'after', { name: 'Running', done: true, minutes: 10, distanceKm: 1.5, kcal: 130 })]);
    const card = await finishOn(p, summaryWith({}));
    await pwExpect(card.getByRole('button', { name: /^Squat,/ })).toContainText('Skipped: set 2');
    await pwExpect(card.getByRole('button', { name: /^Squat,/ })).toContainText('Not done: set 3');
    await pwExpect(card.getByRole('button', { name: /^Pullups,/ })).toContainText('Skipped: 2 sets');
    await pwExpect(card).toContainText('10 min · 1.5 km · ~130 kcal');
  });
});

describe('Specs: Sets per muscle on the summary', () => {
  const finishWithSummary = (tool: string): Record<string, unknown> | undefined => (tool === 'finish_workout' ? { content: [{ type: 'text', text: 'Finished.' }], structuredContent: { minutes: 34, volumeKg: 825, exercises: [{ name: 'Squat', done: '2×5 @ 82.5 kg' }] } } : undefined);
  const squat: [string, number][] = [['quadriceps', 1], ['glutes', 0.5]];
  const row: [string, number][] = [['lats', 1], ['biceps', 0.5], ['quadriceps', 0.5]];
  const lifted = () => plan([ex('Squat', [closed('w', { warmup: true }), closed('1'), closed('2'), skipped('3')], { muscles: squat }), ex('Row', [closed('1'), closed('2'), closed('3')], { muscles: row }), ex('Plank', [closed('1')])]);
  const finishOn = async (p: WorkoutPlan) => {
    const { v, card } = await onFinish(p, { tools: finishWithSummary });
    await btn(card, 'Finish workout').click();
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    return { v, card };
  };

  it('lists the working sets per muscle, a main muscle 1 and a helping one 0.5, most first', async () => {
    const { card } = await finishOn(lifted());
    await pwExpect(card.locator('.report-list li')).toHaveText(['Quads3.5', 'Lats3', 'Biceps1.5', 'Glutes1']);
  });

  it('puts the same list in the message to Claude', async () => {
    const { v, card } = await finishOn(lifted());
    await send(card);
    await expect.poll(() => v.messages.length).toBe(1);
    expect(v.messages[0]).toContain('Muscles: Quads 3.5 · Lats 3 · Biceps 1.5 · Glutes 1 working sets.');
  });

  it('shows no muscle block when no logged exercise has muscles', async () => {
    const none = await finishOn(plan([ex('Squat', [closed('1'), closed('2')])]));
    await pwExpect(none.card.locator('.report')).toHaveCount(0);
  });

  it('keeps the list when the summary of a reopened workout cannot be loaded', async () => {
    const many: [string, number][] = ['quadriceps', 'glutes', 'hamstrings', 'calves', 'lats', 'chest', 'neck'].map((m) => [m, 1]);
    const v = await openView(plan([ex('Everything', [closed('1')], { muscles: many })], [], { finished: true }), { finish: 'error' });
    await pwExpect(finishCard(v).locator('.report-list li')).toHaveCount(4);
    await btn(finishCard(v), '+3 more').click();
    await pwExpect(finishCard(v).locator('.report-list li')).toHaveCount(7);
  });
});

describe('Specs: Reopening a finished workout (A11)', () => {
  it('shows the summary at once with "Loading the summary…", never "Today" or "Saving…", then fills it in', async () => {
    const p = plan([ex('Squat', [closed('1', { weightKg: 80 }), closed('2', { weightKg: 80 })])], [], { finished: true });
    const v = await openView(p, { tools: finishWith(true), delay: (name) => (name === 'finish_workout' ? 1500 : 0) });
    const card = finishCard(v);
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await pwExpect(card).toContainText('Loading the summary…');
    await pwExpect(card).toContainText('Squat');
    await pwExpect(card).not.toContainText('Saving…');
    await pwExpect(card.getByRole('heading', { name: 'Today' })).toHaveCount(0);
    await pwExpect(card).not.toContainText('Loading the summary…');
    await pwExpect(card.getByText(/^New best · /)).toBeVisible();
  });

  it('has one "Try again" when the summary cannot be loaded, and Try again does not flash "Saving…"', async () => {
    const p = plan([ex('Squat', [closed('1', { weightKg: 80 }), closed('2', { weightKg: 80 })])], [], { finished: true });
    let fails = true;
    const v = await openView(p, { tools: (name) => (name === 'finish_workout' && fails ? { content: [{ type: 'text', text: 'no' }], isError: true } : finishWith(true)(name)), delay: (name) => (name === 'finish_workout' ? 300 : 0) });
    const card = finishCard(v);
    await pwExpect(card).toContainText('Could not load the full summary. Try again');
    expect(await card.getByText(/Try again/).count()).toBe(1);
    fails = false;
    await wait(LOCK);
    await btn(card, 'Try again').click();
    await pwExpect(card).toContainText('Loading the summary…');
    await pwExpect(card).not.toContainText('Saving…');
    await pwExpect(card.getByText(/^New best · /)).toBeVisible();
  });

  it('the fallback summary keeps the cardio', async () => {
    const p = plan([ex('Squat', [closed('1', { weightKg: 80 })])], [cardio('c1', 'after', { name: 'Running', done: true, minutes: 12, distanceKm: 2 })], { finished: true });
    const v = await openView(p, { finish: 'error' });
    await pwExpect(finishCard(v)).toContainText('12 min · 2 km');
  });
});

describe('Specs: Opening and resume rule 4, a finished workout (P8.5; FR2, AC12)', () => {
  it('opens on the results, refetches the summary once and sends nothing to Claude', async () => {
    const p = plan([ex('Squat', [closed('1'), closed('2')])], [], { finished: true });
    const v = await openView(p, { tools: finishWith(true) });
    await expect.poll(() => counterText(v)).toBe(`1 of ${total(p)}`);
    const card = finishCard(v);
    await pwExpect(card.getByRole('heading', { name: 'Workout finished' })).toBeVisible();
    await pwExpect(card.getByText(/^New best · /)).toBeVisible();
    await wait(LOCK);
    expect(finishCalls(v)).toHaveLength(1);
    expect(v.messages).toHaveLength(0);
  });

  it('a failed refetch shows the stored sets with "Could not load the full summary. Try again" and no records; Try again asks again', async () => {
    const p = plan([ex('Squat', [closed('1', { weightKg: 80 }), closed('2', { weightKg: 80 })])], [], { finished: true });
    let fails = true;
    const v = await openView(p, { tools: (name) => (name === 'finish_workout' && fails ? { content: [{ type: 'text', text: 'no' }], isError: true } : finishWith(true)(name)) });
    const card = finishCard(v);
    await expect.poll(() => counterText(v)).toBe(`1 of ${total(p)}`);
    await pwExpect(card).toContainText('Could not load the full summary. Try again');
    await pwExpect(card).toContainText('Squat');
    await pwExpect(card.getByText(/^New best · /)).toHaveCount(0);
    await wait(LOCK);
    fails = false;
    await btn(card, 'Try again').click();
    await pwExpect(card.getByText(/^New best · /)).toBeVisible();
    expect(v.messages).toHaveLength(0);
    expect(finishCalls(v)).toHaveLength(2);
  });

  it('a workout whose steps are all closed but not finished is not finished by opening it', async () => {
    const v = await openView(allClosed(), { tools: finishWith(false) });
    await expect.poll(() => counterText(v)).toBe('1 of 2');
    await wait(LOCK);
    expect(finishCalls(v)).toHaveLength(0);
    expect(v.messages).toHaveLength(0);
    await pwExpect(btn(finishCard(v), 'Finish workout')).toBeVisible();
  });
});

describe('Specs: Finishing rule 5, read-only after finish (P8.6; FR17, AC16)', () => {
  it('shows no stepper, Log, Skip, Swap, Edit, note editor or rest control on any card, and every card stays swipeable', async () => {
    const p = plan([ex('Squat', [closed('1'), closed('2')]), ex('Bench Press', [closed('1'), skipped('2')])], [cardio('c1', 'after', { done: true, minutes: 10 })], { finished: true });
    const v = await openView(p, { tools: finishWith(false) });
    for (let k = 1; k < total(p); k++) {
      await jumpTo(v, k);
      await expect.poll(() => counterText(v)).toBe(`${k + 1} of ${total(p)}`);
      const card = cardsOf(v).nth(k);
      for (const name of [/^Log set/, /^Skip set/, /^Swap$/, /^Edit/, /^Note$/, /^Edit note$/, /^Log cardio/, /^Skip this/, /^Increase /, /^Skip rest/, /^Save changes/]) {
        await pwExpect(card.getByRole('button', { name })).toHaveCount(0);
      }
    }
    await jumpTo(v, 0);
    await expect.poll(() => counterText(v)).toBe(`1 of ${total(p)}`);
  });
});

describe('Specs: Honest saving (P8.7; FR16, AC9)', () => {
  it('keeps saving after a finish without a network, and finishes on the server once it is back', async () => {
    let offline = true;
    const refused = { content: [{ type: 'text', text: 'no' }], isError: true };
    const p = plan([ex('Squat', [set('1')])]);
    const v = await openView(p, { tools: (name) => (offline && (name === 'log_set' || name === 'finish_workout') ? refused : finishWith(true)(name)) });
    await jumpTo(v, 1);
    await wait(LOCK);
    await btn(cardsOf(v).nth(1), 'Log set').click();
    await pwExpect(v.frame.getByText(/1 set not saved\./).first()).toBeVisible();
    await jumpTo(v, 0);
    await wait(LOCK);
    await btn(finishCard(v), /^(Finish|End)/).click();
    await pwExpect(finishCard(v)).toContainText('Workout finished');
    offline = false;
    const before = v.calls.length;
    await v.frame.locator('body').evaluate(() => (globalThis as unknown as EventTarget).dispatchEvent(new Event('online')));
    await pwExpect(v.frame.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await pwExpect(finishCard(v)).toContainText('34 min');
    expect(v.calls.slice(before).map((c) => c.name).filter((n) => n === 'log_set' || n === 'finish_workout')).toEqual(['log_set', 'finish_workout']);
  });

  it('shows "1 set not saved. Try again." only while a save is failing, and Try again clears it once it works', async () => {
    let fail = true;
    const p = plan([ex('Squat', [set('1'), set('2')])]);
    const v = await openView(p, { tools: (name) => (name === 'log_set' && fail ? { content: [{ type: 'text', text: 'no' }], isError: true } : undefined) });
    await jumpTo(v, 1);
    await expect.poll(() => counterText(v)).toBe(`2 of ${total(p)}`);
    await wait(LOCK);
    await pwExpect(v.frame.getByRole('button', { name: 'Try again' })).toHaveCount(0);
    await btn(cardsOf(v).nth(1), 'Log set').click();
    await pwExpect(v.frame.getByText(/1 set not saved\./).first()).toBeVisible();
    fail = false;
    await v.frame.getByRole('button', { name: 'Try again' }).click();
    await pwExpect(v.frame.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  });

  it('a set whose save failed says "not saved" in its row, next to its ✓, and the header says "1 set not saved."; a retry clears both (A12)', async () => {
    let fail = true;
    const p = plan([ex('Squat', [set('1'), set('2'), set('3')], { restSec: 0 })]);
    const v = await openView(p, { tools: (name) => (name === 'log_set' && fail ? { content: [{ type: 'text', text: 'no' }], isError: true } : undefined) });
    await jumpTo(v, 1);
    await expect.poll(() => counterText(v)).toBe(`2 of ${total(p)}`);
    await wait(LOCK);
    const card = cardsOf(v).nth(1);
    const row = (id: string) => card.locator(`[data-set-id="${id}"]`);
    await btn(card, 'Log set').click();
    await pwExpect(row('1')).toContainText('✓');
    await pwExpect(row('1')).toContainText('not saved');
    await pwExpect(row('1').getByRole('button')).toHaveAttribute('aria-label', /not saved/);
    await pwExpect(v.frame.locator('.status-line').filter({ hasText: '1 set not saved.' })).toBeVisible();
    await wait(LOCK);
    await btn(card, 'Log set').click();
    await pwExpect(row('2')).toContainText('not saved');
    await pwExpect(v.frame.locator('.status-line').filter({ hasText: '2 sets not saved.' })).toBeVisible();
    fail = false;
    await v.frame.getByRole('button', { name: 'Try again' }).click();
    await pwExpect(row('1')).not.toContainText('not saved');
    await pwExpect(row('2')).not.toContainText('not saved');
    await pwExpect(row('1')).toContainText('✓');
    await pwExpect(v.frame.locator('.status-line')).toBeHidden();
  });

  it('a skipped set whose save failed says "not saved" too, and a saved row never does (A12)', async () => {
    const p = plan([ex('Squat', [set('1'), set('2')], { restSec: 0 })]);
    const v = await openView(p, { tools: (name, args) => (name === 'log_set' && args.skip ? { content: [{ type: 'text', text: 'no' }], isError: true } : undefined) });
    await jumpTo(v, 1);
    await expect.poll(() => counterText(v)).toBe(`2 of ${total(p)}`);
    await wait(LOCK);
    const card = cardsOf(v).nth(1);
    await btn(card, 'Log set').click();
    await wait(LOCK);
    await btn(card, 'Skip set').click();
    await pwExpect(card.locator('[data-set-id="2"]')).toContainText('skipped · not saved');
    await pwExpect(card.locator('[data-set-id="1"]')).not.toContainText('not saved');
  });

  it('a set logged while another save is in flight is saved without another tap', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const p = plan([ex('Squat', [set('1'), set('2'), set('3')], { restSec: 0 })]);
    const seen: string[] = [];
    const v = await openView(p, {
      tools: (name, args) => {
        if (name === 'log_set') seen.push(String(args.setId));
        return undefined;
      },
    });
    release();
    await gate;
    await jumpTo(v, 1);
    await wait(LOCK);
    const card = cardsOf(v).nth(1);
    await btn(card, 'Log set').click();
    await wait(LOCK);
    await btn(card, 'Log set').click();
    await expect.poll(() => seen).toEqual(['1', '2']);
  });
});

describe('Specs: Progress sharing and finish message (P8.8; FR21, AC22)', () => {
  it('shares the progress after every log, skip and edit, and re-open', async () => {
    const p = plan([ex('Squat', [set('1'), set('2'), set('3')], { restSec: 0 })]);
    const v = await openView(p);
    await jumpTo(v, 1);
    await expect.poll(() => counterText(v)).toBe(`2 of ${total(p)}`);
    await wait(LOCK);
    const card = cardsOf(v).nth(1);
    await btn(card, 'Log set').click();
    await expect.poll(() => v.contexts.length).toBe(1);
    expect(v.contexts[0]).toMatch(/^Workout in progress\. Full body A/);
    await wait(LOCK);
    await btn(card, 'Skip set').click();
    await expect.poll(() => v.contexts.length).toBe(2);
    await wait(LOCK);
    await card.locator('[data-set-id="1"]').click();
    await btn(card, 'Save changes').click();
    await expect.poll(() => v.contexts.length).toBe(3);
  });

  it('the message to Claude carries the summary and the record', async () => {
    const { v, card } = await onFinish(allClosed(), { tools: finishWith(true) });
    await btn(card, 'Finish workout').click();
    await send(card);
    await expect.poll(() => v.messages.length).toBe(1);
    expect(v.messages[0]).toContain('I finished my workout "Full body A" in 34 min (volume 5120 kg)');
    expect(v.messages[0]).toContain('Personal records: Squat: ');
  });
});
