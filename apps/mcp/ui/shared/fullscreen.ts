// A "Full screen" button for the views that are better with room (dashboard, review, plans): the MCP Apps way of asking the host to give the view the
// whole screen (ui/request-display-mode). It appears only when the host says it can (availableDisplayModes lists "fullscreen"): on a host that cannot,
// nothing is added and nothing changes. Which hosts can is theirs to say, so this is also how to find out whether Claude's phone app does.
import type { App } from '@modelcontextprotocol/ext-apps';

/** What a view tells the host it supports. A host offers a mode only if the view says it can show it. */
export const APP_CAPABILITIES = { availableDisplayModes: ['inline', 'fullscreen'] as ('inline' | 'fullscreen')[] };

const STYLE = `
.fs-row{display:flex;justify-content:flex-end;padding:6px 10px 0;margin:0}
.fs-row[hidden]{display:none}
.fs-toggle{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:6px 12px;border:1px solid var(--color-border-primary,rgba(128,128,128,.4));border-radius:999px;background:var(--color-background-secondary,transparent);color:var(--color-text-secondary,inherit);font:inherit;font-size:13px;cursor:pointer}
.fs-toggle:focus-visible{outline:2px solid var(--color-ring-primary,currentColor);outline-offset:2px}
.fs-toggle svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
`;

// Corners pointing out (enter) and in (leave), as path data.
const ENTER = 'M10 2h4v4M6 14H2v-4M14 2 9.5 6.5M2 14l4.5-4.5';
const LEAVE = 'M14 6h-4V2M2 10h4v4M10 6l4.5-4.5M6 10l-4.5 4.5';

type Mode = 'inline' | 'fullscreen';

function icon(doc: Document, d: string): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

/**
 * Puts the button at the top of the page, hidden until the host offers full screen, and keeps it in step with the host (the mode can change from the
 * host's own controls too). Call once, after `app.connect()`. It listens with addEventListener, so the view's own onhostcontextchanged stays as it is.
 */
export function installFullscreen(app: App, doc: Document = document): void {
  const style = doc.createElement('style');
  style.textContent = STYLE;
  doc.head.append(style);

  const row = doc.createElement('div');
  row.className = 'fs-row';
  row.hidden = true;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'fs-toggle';
  row.append(button);
  doc.body.prepend(row);

  let mode: Mode = 'inline';
  let busy = false;
  const render = () => {
    const full = mode === 'fullscreen';
    const label = doc.createElement('span');
    label.textContent = full ? 'Exit full screen' : 'Full screen';
    button.replaceChildren(icon(doc, full ? LEAVE : ENTER), label);
    button.setAttribute('aria-label', full ? 'Exit full screen' : 'Show this full screen');
  };
  /** Reads what the host says: whether it offers full screen, and which mode the view is in now. */
  const sync = () => {
    const ctx = app.getHostContext();
    row.hidden = !ctx?.availableDisplayModes?.includes('fullscreen');
    if (ctx?.displayMode === 'fullscreen' || ctx?.displayMode === 'inline') mode = ctx.displayMode;
    render();
  };

  button.addEventListener('click', () => {
    if (busy) return;
    busy = true;
    // The host answers with the mode it actually set, which may not be the one asked for: the button follows the answer, not the wish.
    app
      .requestDisplayMode({ mode: mode === 'fullscreen' ? 'inline' : 'fullscreen' })
      .then((res) => {
        mode = res.mode === 'fullscreen' ? 'fullscreen' : 'inline';
      })
      .catch(() => {})
      .finally(() => {
        busy = false;
        render();
      });
  });

  app.addEventListener('hostcontextchanged', sync);
  sync();
}
