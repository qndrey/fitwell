// The parts every "make a picture" panel has: a row of choices, a tick, and saving or copying the canvas. The canvas is the preview and the saved picture at once.
import type { App } from '@modelcontextprotocol/ext-apps';
import { h } from './dom';
import { textButton } from './icons';

const toBlob = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));

/** A row of choices of which exactly one is on. */
export function choice<T extends string>(label: string, entries: readonly (readonly [T, string])[], get: () => T, set: (v: T) => void): HTMLElement {
  const sync = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(entries[i]![0] === get())));
  const buttons = entries.map(([value, text]) => textButton(null, text, () => (set(value), sync()), { pressed: get() === value }));
  return h('div', { className: 'choices wrap', role: 'group', 'aria-label': label }, ...buttons);
}

export const check = (text: string, get: () => boolean, set: (v: boolean) => void): HTMLElement =>
  h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: get(), onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }), text);

/** Save and copy for a canvas, with the line that says how it went and the picture to press and hold where neither works. */
export function cardActions(app: App, canvas: HTMLCanvasElement, fileName: string): { element: HTMLElement; changed: () => void } {
  const status = h('p', { className: 'muted small', role: 'status' });
  const fallback = h('div', {});
  const showImage = (message: string) => {
    status.textContent = message;
    fallback.replaceChildren(h('img', { className: 'card-image', src: canvas.toDataURL('image/png'), alt: canvas.getAttribute('aria-label') ?? 'The card' }));
  };

  async function save() {
    // A sandboxed view cannot download by itself: the host does it (and usually asks first), when it can.
    if (!app.getHostCapabilities()?.downloadFile) return showImage('This app cannot save files from here. Press and hold the picture to save it.');
    try {
      const r = await app.downloadFile({ contents: [{ type: 'resource', resource: { uri: `file:///${fileName}`, mimeType: 'image/png', blob: canvas.toDataURL('image/png').split(',')[1]! } }] });
      status.textContent = r.isError ? 'Not saved.' : 'Saved.';
    } catch {
      showImage('Saving did not work here. Press and hold the picture to save it.');
    }
  }

  async function copy() {
    try {
      const blob = await toBlob(canvas);
      if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no clipboard');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      status.textContent = 'Copied.';
    } catch {
      showImage('Copying is blocked here. Press and hold the picture to copy or save it.');
    }
  }

  return {
    element: h('div', { className: 'share-end' }, h('div', { className: 'share-actions' }, textButton(null, 'Save picture', () => void save()), textButton(null, 'Copy picture', () => void copy())), status, fallback),
    /** The picture changed: what was said about the last one, and the last one itself, go. */
    changed: () => {
      status.textContent = '';
      fallback.replaceChildren();
    },
  };
}
