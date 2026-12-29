// A bare MCP Apps host for the read-only views (dashboard, review, food): it answers the handshake and sends one tool result.
// The built view runs in a real Chromium inside an iframe, as Claude embeds it. Nothing of the view is mocked.
import { chromium, type Browser, type BrowserContext, type FrameLocator, type Page } from 'playwright';

interface HostWindow {
  window: { __send(message: unknown): void };
  document: { getElementById(id: string): { srcdoc: string } | null };
}

export interface OpenedView {
  page: Page;
  frame: FrameLocator;
  /** Tool calls the view made, in order. */
  calls: { name: string; args: Record<string, unknown> }[];
  /** The display modes the view asked for (ui/request-display-mode), in order. */
  displayRequests: string[];
  /** What the view told the host it can do, when it said hello. */
  appCapabilities(): Record<string, unknown> | undefined;
}

let browser: Browser | null = null;
const contexts: BrowserContext[] = [];

export async function launch() {
  browser = await chromium.launch();
}

export async function closeAll() {
  for (const c of contexts.splice(0)) await c.close();
  await browser?.close();
  browser = null;
}

export async function openView(html: string, result: unknown, o: { theme?: 'light' | 'dark'; /** What the computer is set to, which need not be what the chat is. */ system?: 'light' | 'dark'; width?: number; tools?: (name: string, args: Record<string, unknown>) => unknown; hostCapabilities?: Record<string, unknown>; /** What reading a server resource answers; without it the host refuses, as some chats do. */ resources?: (uri: string) => { uri: string; mimeType?: string; blob: string } | undefined; /** More for the host context, e.g. availableDisplayModes. */ hostContext?: Record<string, unknown>; /** The mode the host sets when asked (default: the one asked for). */ displayModeAnswer?: (asked: string) => string; /** Who the host says it is. */ hostName?: string; scale?: number } = {}): Promise<OpenedView> {
  const context = await browser!.newContext({ viewport: { width: o.width ?? 398, height: 1000 }, deviceScaleFactor: o.scale ?? 1, colorScheme: o.system ?? 'light' });
  contexts.push(context);
  const page = await context.newPage();
  const calls: OpenedView['calls'] = [];
  const displayRequests: string[] = [];
  let appCapabilities: Record<string, unknown> | undefined;
  await page.exposeFunction('__toHost', async (msg: { id?: number; method: string; params?: Record<string, unknown> }) => {
    if (msg.method === 'ui/initialize') {
      appCapabilities = (msg.params?.appCapabilities ?? undefined) as Record<string, unknown> | undefined;
      return { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2026-01-26', hostInfo: { name: o.hostName ?? 'test-host', version: '1' }, hostCapabilities: o.hostCapabilities ?? {}, hostContext: { theme: o.theme ?? 'light', displayMode: 'inline', platform: 'web', ...o.hostContext } } };
    }
    if (msg.method === 'ui/request-display-mode') {
      const asked = String(msg.params?.mode);
      displayRequests.push(asked);
      return { jsonrpc: '2.0', id: msg.id, result: { mode: o.displayModeAnswer?.(asked) ?? asked } };
    }
    if (msg.method === 'ui/notifications/initialized') {
      setTimeout(() => void page.evaluate((r) => (globalThis as unknown as HostWindow).window.__send({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: r }), result), 0);
      return null;
    }
    if (msg.method === 'tools/call') {
      const name = String(msg.params?.name);
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
      calls.push({ name, args });
      return { jsonrpc: '2.0', id: msg.id, result: o.tools?.(name, args) ?? { content: [{ type: 'text', text: 'ok' }] } };
    }
    if (msg.method === 'resources/read') {
      const c = o.resources?.(String(msg.params?.uri));
      return c ? { jsonrpc: '2.0', id: msg.id, result: { contents: [c] } } : { jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Not supported' } };
    }
    // A file the view asks the host to save, or a message it sends to the chat, is recorded like a tool call, under the method's own name.
    if (msg.method === 'ui/download-file' || msg.method === 'ui/message') calls.push({ name: msg.method, args: (msg.params ?? {}) as Record<string, unknown> });
    return msg.id !== undefined ? { jsonrpc: '2.0', id: msg.id, result: {} } : null;
  });
  await page.setContent(
    `<!doctype html><html><body style="margin:0"><iframe id="v" sandbox="allow-scripts" style="width:100%;height:1300px;border:0"></iframe>
    <script>
      const f = document.getElementById('v');
      window.__send = (m) => f.contentWindow.postMessage(m, '*');
      window.addEventListener('message', async (e) => {
        if (e.source !== f.contentWindow) return;
        const reply = await window.__toHost(e.data);
        if (reply) window.__send(reply);
      });
    </script></body></html>`,
  );
  await page.evaluate((h) => {
    const el = (globalThis as unknown as HostWindow).document.getElementById('v');
    if (el) el.srcdoc = h;
  }, html);
  return { page, frame: page.frameLocator('#v'), calls, displayRequests, appCapabilities: () => appCapabilities };
}
