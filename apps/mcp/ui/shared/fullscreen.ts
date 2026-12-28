// A full screen icon for the views that are better with room (dashboard, review, plans, the workout player): the MCP Apps way of asking the host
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

/** Claude draws its own controls (a full screen button on the card around a view, an × to leave full screen), so ours would be a second one. */
export const hostHasOwnButton = (hostName: string | undefined) => /claude/i.test(hostName ?? '');

const STYLE = `
.fs-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:44px;min-height:44px;margin:-6px -6px -6px 0;padding:0;border:0;border-radius:999px;background:transparent;color:inherit;cursor:pointer}
.fs-icon[hidden]{display:none}
.fs-icon:focus-visible{outline:2px solid var(--color-ring-primary,currentColor);outline-offset:-2px}
.fs-icon svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round}
/* A page without a header line of its own: the icon floats in the corner and takes no room. */
.fs-icon.fs-float{position:absolute;top:calc(var(--hi-t,0px) + 4px);right:calc(var(--hi-r,0px) + 4px);margin:0;z-index:5}
/* Full screen on a host that lays its own controls over the view: keep clear of them. The player (html.fullscreen) pads its own frame, the pages their body. */
html.host-fs:not(.fullscreen) body{box-sizing:border-box;padding:var(--hi-t,0px) var(--hi-r,0px) var(--hi-b,0px) var(--hi-l,0px)}
html.host-fs.fullscreen #app{box-sizing:border-box;padding:var(--hi-t,0px) max(var(--hi-r,0px),var(--fs-side,0px)) var(--hi-b,0px) max(var(--hi-l,0px),var(--fs-side,0px))}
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
  /** The mode the view is in, and whether the host offers full screen at all. */
  mode(): DisplayMode;
  offered(): boolean;
  /** Asks the host for a mode, for a view that needs one without its button being pressed. Follows what the host answers. */
  request(mode: DisplayMode): Promise<void>;
}

export interface FullscreenOptions {
  /** The mode the view is in now, told at the start and on every change (the host's own controls too): where a view makes room for it. */
  onMode?(mode: DisplayMode): void;
  /** An extra `className` for the button (a title-bar button of the view's own, so it looks like its neighbours). */
  buttonClass?: string;
  /** The view's icon class, for the SVG inside the button. */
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
  button.className = `fs-icon ${opts.buttonClass ?? ''}`.trim();
  button.hidden = true;

  let mode: DisplayMode = 'inline';
  let told: DisplayMode | null = null;
  let ctx: ReturnType<App['getHostContext']>;
  let busy = false;
  const render = () => {
    const full = mode === 'fullscreen';
    button.hidden = !ctx?.availableDisplayModes?.includes('fullscreen') || hostHasOwnButton(app.getHostVersion()?.name);
    const svg = icon(doc, full ? LEAVE : ENTER);
    if (opts.iconClass) svg.setAttribute('class', opts.iconClass);
    button.replaceChildren(svg);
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
    if (ctx?.displayMode === 'fullscreen' || ctx?.displayMode === 'inline') mode = ctx.displayMode;
    render();
  };

  const request = (wanted: DisplayMode) => {
    if (busy) return Promise.resolve();
    busy = true;
    // The host answers with the mode it actually set, which may not be the one asked for: the button follows the answer, not the wish.
    return app
      .requestDisplayMode({ mode: wanted })
      .then((res) => {
        mode = res.mode === 'fullscreen' ? 'fullscreen' : 'inline';
      })
      .catch(() => {})
      .finally(() => {
        busy = false;
        render();
      });
  };
  button.addEventListener('click', () => void request(mode === 'fullscreen' ? 'inline' : 'fullscreen'));

  app.addEventListener('hostcontextchanged', sync);
  render();
  return { element: button, sync, request, mode: () => mode, offered: () => Boolean(ctx?.availableDisplayModes?.includes('fullscreen')) };
}

/** Where a page's icon goes: an empty `.titleextra` slot of a card title bar, else the end of its first header line or title row, else (nothing like it) it floats in the corner. */
const HOMES = ['#app .titleextra', '#app header', '#app .titlebar', '#app .top'];

/**
 * The icon for the views that are plain pages, placed in the header line the page already has so it takes no row of its own, and kept there when the
 * page draws itself again (it redraws by replacing its content). A page without a header line gets it floating in the corner. Hidden until the host
 * offers full screen. Call once, after `app.connect()`.
 */
export function installFullscreen(app: App, doc: Document = document): void {
  const control = fullscreenControl(app, {}, doc);
  const button = control.element;
  const place = () => {
    const home = HOMES.map((q) => doc.querySelector(q)).find((el): el is Element => el !== null);
    const target = home ?? doc.body;
    button.classList.toggle('fs-float', !home);
    button.classList.toggle('navbtn', home?.classList.contains('titleextra') === true);
    if (button.parentElement !== target || target.lastElementChild !== button) target.append(button);
  };
  place();
  new MutationObserver(place).observe(doc.body, { childList: true, subtree: true });
  control.sync();
}
