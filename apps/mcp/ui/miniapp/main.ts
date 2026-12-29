// The page a Telegram Mini App button opens (T7), or a link sent over WhatsApp: Claude's way of showing a view, for chat apps. It plays the host: connects to
// the person's own Fitwell data at /app/mcp (authenticated by what Telegram signed, or by the pass in a WhatsApp link), fetches the view's page, and passes the view its data and its tool calls
// through the same bridge Claude uses. Adapted from dev-host/host.ts.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps';
import { trip } from '../shared/pictures';
import { isMiniAppView, LIFT_QUERY_MAX, MINI_APP_VIEWS, workoutStartArgs } from '../../src/app/views';

interface TelegramWebApp {
  initData: string;
  colorScheme: 'light' | 'dark';
  ready(): void;
  expand(): void;
  onEvent(event: string, handler: () => void): void;
  openLink(url: string): void;
  /** Bot API 7.7: swiping down no longer closes the app (a workout is full of swipes and scrolling). */
  disableVerticalSwipes?(): void;
}
const tg = (globalThis as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;

const statusEl = document.getElementById('status')!;
const iframe = document.getElementById('view') as HTMLIFrameElement;
const say = (text: string, error = false) => {
  statusEl.textContent = text;
  if (error) statusEl.prepend(Object.assign(new Image(), { src: trip.src, alt: '' }));
  statusEl.className = error ? 'status error' : 'status';
  statusEl.hidden = false;
};

/** The pass from a WhatsApp link ("#link=..."): kept for this tab (so a reload works) and taken off the address bar. Telegram's own data wins when there is any. */
function passFromLink(): string | null {
  const fresh = /[#&]link=([\w.-]+)/.exec(location.hash)?.[1] ?? null;
  try {
    if (fresh) {
      sessionStorage.setItem('fitwell-pass', fresh);
      history.replaceState(null, '', location.pathname + location.search);
    }
    return fresh ?? sessionStorage.getItem('fitwell-pass');
  } catch {
    return fresh;
  }
}
const pass = passFromLink();

const dark = matchMedia('(prefers-color-scheme: dark)');
const theme = () => ((tg ? tg.colorScheme === 'dark' : dark.matches) ? 'dark' : 'light');
const applyTheme = () => (document.documentElement.dataset.theme = theme());
applyTheme();

async function open(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const name = params.get('v');
  if (!isMiniAppView(name)) return say('This view does not exist.', true);
  // Without Telegram's signed data or a pass from a link there is no way to know whose it is: nothing is shown.
  const proof = tg?.initData ? `tma ${tg.initData}` : pass ? `link ${pass}` : null;
  if (!proof) return say('Open this from the link in your Fitwell chat.', true);
  tg?.ready();
  tg?.expand();
  if (tg) tg.onEvent('themeChanged', applyTheme);
  else dark.addEventListener('change', applyTheme);

  const view = MINI_APP_VIEWS[name];
  const args: Record<string, unknown> = { ...view.args };
  if (name === 'lift') {
    const query = params.get('q')?.trim().slice(0, LIFT_QUERY_MAX);
    if (!query) return say('Which exercise? Ask the coach for it by name.', true);
    args.query = query;
  }

  // The workout player is a full screen frame (its own scrolling, the buttons at the bottom of the screen); the other views are as tall as their content.
  const full = name === 'workout';
  if (full) {
    const start = workoutStartArgs(params);
    if (!start) return say('Choose a workout with /workout in the chat.', true);
    Object.assign(args, start);
    tg?.disableVerticalSwipes?.();
    iframe.style.height = '100dvh';
  }
  // 'web', not 'mobile': Telegram's own bar (or the browser's) is outside the view and nothing lies over it, so the view keeps the whole frame (ui/shared/fullscreen.ts).
  // fitwellChat: false says there is no chat with a model behind this host (the player then leaves out what talks to one).
  const context = (): McpUiHostContext & { fitwellChat: false } => ({ theme: theme(), platform: 'web', displayMode: full ? 'fullscreen' : 'inline', fitwellChat: false });

  const client = new Client({ name: 'fitwell-miniapp', version: '0.1.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL('/app/mcp', location.origin), { requestInit: { headers: { Authorization: proof } } }));
  } catch {
    return say(tg ? 'I could not open this. Send /start in the chat to connect your Fitwell account, then try again.' : 'This link has run out or your account is no longer connected. Ask for it again in the chat.', true);
  }
  const result = await client.callTool({ name: view.tool, arguments: args });
  if (result.isError) return say((result.content as { text?: string }[] | undefined)?.[0]?.text ?? 'That did not work.', true);
  const html = (await client.readResource({ uri: view.uri })).contents[0] as { text?: string } | undefined;
  if (!html?.text) return say('That view could not be loaded.', true);

  iframe.srcdoc = html.text;
  iframe.hidden = false;
  statusEl.hidden = true;
  await new Promise((resolve) => iframe.addEventListener('load', resolve, { once: true }));

  const bridge = new AppBridge(client, { name: 'fitwell-miniapp', version: '0.1.0' }, { serverTools: {}, serverResources: {}, openLinks: {}, logging: {} }, { hostContext: context() });
  // The view is as tall as its content and the page scrolls (Telegram's own scrolling, which keeps its swipe-to-close in step).
  bridge.onsizechange = ({ height }) => {
    if (height && !full) iframe.style.height = `${height}px`;
  };
  // What a view tells "the chat" has nowhere to go here: accepted and dropped, so a view never waits on an answer or shows an error for it.
  bridge.onmessage = async () => ({});
  bridge.onupdatemodelcontext = async () => ({});
  bridge.onopenlink = async ({ url }) => {
    if (tg) tg.openLink(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
    return {};
  };
  bridge.oninitialized = () => {
    void bridge.sendToolInput({ arguments: args });
    void bridge.sendToolResult(result as Parameters<typeof bridge.sendToolResult>[0]);
  };
  if (tg) tg.onEvent('themeChanged', () => bridge.setHostContext(context()));
  else dark.addEventListener('change', () => bridge.setHostContext(context()));
  await bridge.connect(new PostMessageTransport(iframe.contentWindow as Window, iframe.contentWindow as Window));
}

open().catch(() => say('Something went wrong opening this. Close it and try again.', true));
