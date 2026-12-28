// Scanning a barcode in the Today view: the decoder reads the bars, the product is looked up and logged, by camera or by typing.
import { expect as pwExpect } from 'playwright/test';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readBarcode } from '../ui/shared/barcode';
import viewHtml from '../src/ui/generated/today';
import { closeAll, launch, openView } from './support/viewHost';

beforeAll(launch, 60_000);
afterAll(closeAll);

const CODE = '5701234567899';
/** The bars of an EAN-13 number as 1s (black) and 0s, with its quiet zones. */
function bars(code: string): string {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
  const G = R.map((p) => [...p].reverse().join(''));
  const parity = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'][Number(code[0])]!;
  const left = [...code.slice(1, 7)].map((d, i) => (parity[i] === 'L' ? L : G)[Number(d)]).join('');
  const right = [...code.slice(7)].map((d) => R[Number(d)]).join('');
  return `${'0'.repeat(12)}101${left}01010${right}101${'0'.repeat(12)}`;
}

describe('reading a barcode', () => {
  it('reads an EAN-13 from pixels, and nothing from a blank picture', () => {
    const line = bars(CODE);
    const width = line.length * 3;
    const height = 60;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) rgba.fill(line[Math.floor((i % width) / 3)] === '1' ? 0 : 255, i * 4, i * 4 + 4);
    expect(readBarcode(rgba, width, height)).toBe(CODE);
    expect(readBarcode(new Uint8ClampedArray(width * height * 4).fill(255), width, height)).toBeNull();
  });
});

const today = { day: '2026-12-28', slot: 'lunch', goals: { kcal: 2200 }, eaten: { kcal: 0, protein: 0, carbs: 0, fat: 0 }, remaining: { kcal: 2200, protein: null }, planned: [], quickAdd: [], waterMl: 0, waterGoalMl: null, steps: null, training: { doneToday: [], assigned: [], suggested: null } };
const product = { barcode: CODE, name: 'Skyr vanilla', brand: 'Test Dairy', kcal: 80, protein: 10, carbs: 9, fat: 0.2, servingG: 150, allergies: ['Skyr vanilla contains milk'] };
const open = () =>
  openView(viewHtml, { content: [], structuredContent: { today } }, {
    width: 320,
    tools: (name) => (name === 'today_find_barcode' ? { content: [], structuredContent: { product } } : { content: [], structuredContent: { today: { ...today, eaten: { ...today.eaten, kcal: 120 }, remaining: { kcal: 2080, protein: null } } } }),
  });

describe('scanning in the Today view', () => {
  it('looks up a typed number, warns about an allergy, and logs the grams', async () => {
    const v = await open();
    await v.frame.getByRole('textbox', { name: 'Barcode number' }).fill('5701234 567899');
    await v.frame.getByRole('button', { name: 'Look up' }).click();
    await pwExpect(v.frame.getByRole('alert')).toContainText('contains milk');
    await pwExpect(v.frame.getByRole('spinbutton', { name: 'Grams eaten' })).toHaveValue('150');
    await v.frame.getByRole('button', { name: 'Log anyway' }).click();
    await pwExpect(v.frame.getByText('Logged 150 g of Skyr vanilla.')).toBeVisible();
    await pwExpect(v.frame.getByText(/2,080 kcal/)).toBeVisible();
    expect(v.calls.filter((c) => c.name.endsWith('barcode')).map((c) => c.args)).toEqual([{ barcode: CODE }, { barcode: CODE, grams: 150 }]);
  }, 30_000);

  it('reads the number from the camera and turns the camera off', async () => {
    const v = await open();
    await v.frame.getByRole('button', { name: 'Scan with camera' }).waitFor();
    // A camera that shows the barcode: a drawn canvas, as a video stream.
    await v.frame.locator('body').evaluate((_, line) => {
      type Canvas = { width: number; height: number; getContext(k: string): { fillStyle: string; fillRect(x: number, y: number, w: number, h: number): void }; captureStream(fps: number): { getTracks(): { stop(): void; readyState: string }[] } };
      const g = globalThis as unknown as { document: { createElement(t: string): Canvas }; navigator: object; __tracks: { readyState: string }[] };
      const canvas = g.document.createElement('canvas');
      canvas.width = line.length * 4;
      canvas.height = 200;
      const c = canvas.getContext('2d');
      const paint = () => [...line].forEach((bit, i) => ((c.fillStyle = bit === '1' ? '#000' : '#fff'), c.fillRect(i * 4, 0, 4, 200)));
      paint();
      setInterval(paint, 50);
      const stream = canvas.captureStream(20);
      g.__tracks = stream.getTracks();
      Object.defineProperty(g.navigator, 'mediaDevices', { value: { getUserMedia: async () => stream }, configurable: true });
    }, bars(CODE));
    await v.frame.getByRole('button', { name: 'Scan with camera' }).click();
    await pwExpect(v.frame.getByText('Skyr vanilla', { exact: true })).toBeVisible({ timeout: 15_000 });
    expect(await v.frame.locator('body').evaluate(() => (globalThis as unknown as { __tracks: { readyState: string }[] }).__tracks.map((t) => t.readyState))).toEqual(['ended']);
  }, 40_000);
});
