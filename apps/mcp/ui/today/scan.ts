// "Scan a barcode" on the Today view: the camera (or the typed number) finds the product, the person gives the grams, and it is logged.
// The picture is read here, in the view: no image is kept or sent, only the number.
import type { App } from '@modelcontextprotocol/ext-apps';
import type { ScannedProduct } from '../../src/analytics/todayTypes';
import { readBarcode } from '../shared/barcode';
import { barcode } from '../shared/paperIcons';
import { picture } from '../shared/picture';
import { h } from '../shared/dom';
import { textButton } from '../shared/icons';

/**
 * The card. It is made once and keeps itself up to date: the rest of the view redraws around it, which must not restart the camera.
 * `onLogged` gets the fresh day once a product is logged.
 */
export function scanCard(app: App, onLogged: (result: Record<string, unknown>) => void): { element: HTMLElement; stop(): void } {
  const body = h('div', { className: 'scanbody' });
  const element = h('section', { className: 'card', 'aria-label': 'Scan a barcode' }, h('h2', { className: 'withicon' }, picture(barcode, 'papericon'), 'Scan a barcode'), body);
  const video = h('video', { muted: true, playsInline: true, autoplay: true, 'aria-label': 'Camera: hold the barcode level inside the picture' });
  const number = h('input', { type: 'text', inputMode: 'numeric', autocomplete: 'off', 'aria-label': 'Barcode number', placeholder: 'or type the number' });
  const grams = h('input', { type: 'number', inputMode: 'decimal', min: '1', max: '5000', 'aria-label': 'Grams eaten' });

  let stream: MediaStream | null = null;
  let timer = 0;
  let product: ScannedProduct | null = null;
  let note = '';
  let busy = false;
  let asked = 0;

  const stop = () => {
    clearTimeout(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
  };

  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await app.callServerTool({ name, arguments: args });
    if (res.isError) throw new Error((res.content as { text?: string }[] | undefined)?.[0]?.text ?? '');
    return (res.structuredContent ?? {}) as Record<string, unknown>;
  };

  async function find(code: string) {
    if (busy) return;
    busy = true;
    note = `Looking up ${code}…`;
    draw();
    try {
      product = (await call('today_find_barcode', { barcode: code })).product as ScannedProduct;
      grams.value = String(product.servingG ?? 100);
      note = '';
    } catch (e) {
      note = (e instanceof Error && e.message) || 'That did not go through. Try again.';
    }
    busy = false;
    draw();
  }

  async function log() {
    const g = Number(grams.value);
    if (!product || busy) return;
    if (!(g >= 1 && g <= 5000)) {
      note = 'Give the grams, from 1 to 5000.';
      return draw();
    }
    busy = true;
    note = '';
    draw();
    try {
      const fresh = await call('today_log_barcode', { barcode: product.barcode, grams: g });
      note = `Logged ${Math.round(g)} g of ${product.name}.`;
      product = null;
      number.value = '';
      onLogged(fresh);
    } catch (e) {
      note = (e instanceof Error && e.message) || 'That did not go through. Try again.';
    }
    busy = false;
    draw();
  }

  function look(canvas: HTMLCanvasElement) {
    if (!stream) return;
    const { videoWidth: w, videoHeight: ht } = video;
    if (w && ht) {
      // The middle of the picture, at a size that decodes quickly.
      const cw = Math.min(800, w);
      const ch = Math.round((ht / 2) * (cw / w));
      canvas.width = cw;
      canvas.height = ch;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(video, 0, ht / 4, w, ht / 2, 0, 0, cw, ch);
      const code = readBarcode(context.getImageData(0, 0, cw, ch).data, cw, ch);
      if (code) {
        stop();
        number.value = code;
        return void find(code);
      }
    }
    timer = window.setTimeout(() => look(canvas), 200);
  }

  async function start() {
    stop();
    const mine = ++asked;
    product = null;
    note = '';
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
      if (mine !== asked) return s.getTracks().forEach((t) => t.stop()); // stopped, or asked again, while the person was deciding
      stream = s;
      video.srcObject = s;
      draw();
      await video.play();
      look(document.createElement('canvas'));
    } catch {
      stop();
      note = 'The camera could not be opened. Type the number under the barcode instead.';
      draw();
    }
  }

  const typed = () => {
    const code = number.value.replace(/\D/g, '');
    if (code.length < 8) {
      note = 'A barcode has 8 to 14 digits.';
      return draw();
    }
    asked++;
    stop();
    void find(code);
  };
  number.addEventListener('keydown', (e) => e.key === 'Enter' && typed());

  function draw() {
    const p = product;
    const focused = document.activeElement;
    body.replaceChildren(
      ...[
        stream ? video : null,
        stream
          ? textButton(null, 'Stop camera', () => (asked++, stop(), draw()), { className: 'action' })
          : textButton(null, 'Scan with camera', () => void start(), { className: 'action', disabled: busy }),
        h('div', { className: 'scanrow' }, number, textButton(null, 'Look up', typed, { className: 'action', disabled: busy })),
        p
          ? h(
              'div',
              { className: 'found' },
              h('p', {}, h('strong', {}, p.name), p.brand ? ` · ${p.brand}` : ''),
              h('p', { className: 'muted small' }, `Per 100 g: ${p.kcal} kcal · ${p.protein} g protein · ${p.carbs} g carbs · ${p.fat} g fat`),
              p.allergies.length ? h('p', { className: 'error', role: 'alert' }, `Allergy warning: ${p.allergies.join('; ')}.`) : null,
              h('div', { className: 'scanrow' }, h('label', {}, grams, ' g'), textButton(null, p.allergies.length ? 'Log anyway' : 'Log it', () => void log(), { className: 'action', disabled: busy })),
            )
          : null,
        note ? h('p', { className: 'muted small', role: 'status' }, note) : null,
      ].filter((x) => x !== null),
    );
    if (focused === number || focused === grams) (focused as HTMLElement).focus({ preventScroll: true });
  }

  // Left or covered: the camera light must not stay on.
  document.addEventListener('visibilitychange', () => document.hidden && stream && (asked++, stop(), draw()));
  draw();
  return { element, stop };
}
