// A "Full screen" button for the views that are better with room (dashboard, review, plans, the workout player): the MCP Apps way of asking the host
// for the whole screen (ui/request-display-mode). It appears only when the host says it can (availableDisplayModes lists "fullscreen"): on a host that
// cannot, nothing shows and nothing changes. Which hosts can is theirs to say, so this is also how to find out whether Claude's phone app does.
import type { App } from '@modelcontextprotocol/ext-apps';

/** What a view tells the host it supports. A host offers a mode only if the view says it can show it. */
export const APP_CAPABILITIES = { availableDisplayModes: ['inline', 'fullscreen'] as ('inline' | 'fullscreen')[] };

export type DisplayMode = 'inline' | 'fullscreen';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * What a phone host covers in full screen when it does not say: measured on a screenshot of Claude's phone app, whose title pill sits over the top of the
 * view (about 104 pt, the status bar included) and whose message box sits over the bottom (about 96 pt). A guess for a host that reports nothing:
 * a host that reports its own insets is believed instead (see `insetsFor`).
 */
export const PHONE_COVERED: Insets = { top: 104, right: 0, bottom: 96, left: 0 };

const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The space a view should keep clear of the host's own controls in full screen: what the host reports (`safeAreaInsets`) when it reports any, else, on a
 * phone, `PHONE_COVERED`, else nothing (a desktop frame has no controls on top of it). Inline the frame is the view's own, so nothing is kept clear.
 */
export function insetsFor(ctx: { displayMode?: string; safeAreaInsets?: Partial<Insets>; platform?: string } | undefined, mode: DisplayMode): Insets {
  if (mode !== 'fullscreen') return NONE;
  const g = ctx?.safeAreaInsets;
  const given: Insets = { top: g?.top ?? 0, right: g?.right ?? 0, bottom: g?.bottom ?? 0, left: g?.left ?? 0 };
  if (given.top || given.right || given.bottom || given.left) return given;
  return ctx?.platform === 'mobile' ? PHONE_COVERED : NONE;
}

const STYLE = `
.fs-row{display:flex;justify-content:flex-end;padding:6px 10px 0;margin:0}
.fs-row[hidden]{display:none}
.fs-toggle{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:6px 12px;border:1px solid var(--color-border-primary,rgba(128,128,128,.4));border-radius:999px;background:var(--color-background-secondary,transparent);color:var(--color-text-secondary,inherit);font:inherit;font-size:13px;cursor:pointer}
.fs-toggle:focus-visible{outline:2px solid var(--color-ring-primary,currentColor);outline-offset:2px}
.fs-toggle svg,.fs-icon svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.fs-icon[hidden]{display:none}
/* Full screen on a host that lays its own controls over the view: keep clear of them. The player (html.fullscreen) pads its own frame, the pages their body. */
html.host-fs:not(.fullscreen) body{box-sizing:border-box;padding:var(--hi-t,0px) var(--hi-r,0px) var(--hi-b,0px) var(--hi-l,0px)}
html.host-fs.fullscreen #app{box-sizing:border-box;padding:var(--hi-t,0px) var(--hi-r,0px) var(--hi-b,0px) var(--hi-l,0px)}
.fs-icon svg{width:20px;height:20px;stroke-width:1.75}
`;

// Corners pointing out (enter) and in (leave), as path data.
const ENTER = 'M10 2h4v4M6 14H2v-4M14 2 9.5 6.5M2 14l4.5-4.5';
const LEAVE = 'M14 6h-4V2M2 10h4v4M10 6l4.5-4.5M6 10l-4.5 4.5';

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

function addStyle(doc: Document) {
  if (doc.getElementById('fs-style')) return;
  const style = doc.createElement('style');
  style.id = 'fs-style';
  style.textContent = STYLE;
  doc.head.append(style);
}

/** Sets (or clears) the space kept clear of the host's controls on the page itself, where the CSS above reads it. */
function applyInsets(doc: Document, insets: Insets) {
  const root = doc.documentElement;
  const any = insets.top || insets.right || insets.bottom || insets.left;
  root.classList.toggle('host-fs', Boolean(any));
  const set = (name: string, px: number) => (px ? root.style.setProperty(name, `${px}px`) : root.style.removeProperty(name));
  set('--hi-t', any ? insets.top : 0);
  set('--hi-r', any ? insets.right : 0);
  set('--hi-b', any ? insets.bottom : 0);
  set('--hi-l', any ? insets.left : 0);
}

export interface FullscreenControl {
  /** The button. Hidden until the host offers full screen. Put it where it belongs. */
  element: HTMLButtonElement;
  /** Reads the host's context again. Call once after `app.connect()` (before it there is no context), for a control made earlier. */
  sync(): void;
}

export interface FullscreenOptions {
  /** Only the icon, with the words as its accessible name: for a title bar. The default is a labelled pill. */
  compact?: boolean;
  /** The mode the view is in now, told at the start and on every change (the host's own controls too): where a view makes room for it. */
  onMode?(mode: DisplayMode): void;
  /** `className` of the button when compact (a title-bar button of the view's own, so it looks like its neighbours). */
  buttonClass?: string;
  /** The view's icon class, for the SVG inside a compact button. */
  iconClass?: string;
}

/**
 * The button itself, wired to the host: pressing it asks for full screen (or for the page back), and it follows the host's answer and the host's own
 * changes. It listens with addEventListener, so a view's own onhostcontextchanged stays as it is. It may be made before `app.connect()`.
 */
export function fullscreenControl(app: App, opts: FullscreenOptions = {}, doc: Document = document): FullscreenControl {
  addStyle(doc);
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = opts.compact ? `fs-icon ${opts.buttonClass ?? ''}`.trim() : 'fs-toggle';
  button.hidden = true;

  let mode: DisplayMode = 'inline';
  let told: DisplayMode | null = null;
  let ctx: ReturnType<App['getHostContext']>;
  let busy = false;
  const render = () => {
    const full = mode === 'fullscreen';
    const svg = icon(doc, full ? LEAVE : ENTER);
    if (opts.iconClass) svg.setAttribute('class', opts.iconClass);
    if (opts.compact) button.replaceChildren(svg);
    else {
      const label = doc.createElement('span');
      label.textContent = full ? 'Exit full screen' : 'Full screen';
      button.replaceChildren(svg, label);
    }
    button.setAttribute('aria-label', full ? 'Exit full screen' : 'Show this full screen');
    button.title = full ? 'Exit full screen' : 'Full screen';
    applyInsets(doc, insetsFor(ctx, mode));
    if (told !== mode) {
      told = mode;
      opts.onMode?.(mode);
    }
  };
  const sync = () => {
    ctx = app.getHostContext();
    button.hidden = !ctx?.availableDisplayModes?.includes('fullscreen');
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
  render();
  return { element: button, sync };
}

/**
 * The labelled button on a row at the top of the page, for the views that are plain pages. The row is there but hidden until the host offers full
 * screen. Call once, after `app.connect()`.
 */
export function installFullscreen(app: App, doc: Document = document): void {
  const row = doc.createElement('div');
  row.className = 'fs-row';
  const control = fullscreenControl(app, {}, doc);
  row.append(control.element);
  doc.body.prepend(row);
  // The row follows the button's own hidden state.
  const follow = () => (row.hidden = control.element.hidden);
  new MutationObserver(follow).observe(control.element, { attributes: true, attributeFilter: ['hidden'] });
  control.sync();
  follow();
}
