// A diagnostic view: which features the person's app allows a view to use (docs/plan-mcp-apps-quality.md). Temporary: remove it once that is answered.
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod';
import hostCheckHtml from '../ui/generated/hostcheck';

export const HOST_CHECK_VIEW_URI = 'ui://fitwell/hostcheck.html';

export function registerHostCheckTools(server: McpServer) {
  registerAppResource(server, 'App check', HOST_CHECK_VIEW_URI, { description: 'Tries what this app allows a view to do.' }, async () => ({
    // Asked for on this view only, so the others never prompt for them.
    contents: [{ uri: HOST_CHECK_VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: hostCheckHtml, _meta: { ui: { permissions: { camera: {}, microphone: {}, geolocation: {}, clipboardWrite: {} } } } }],
  }));

  registerAppTool(
    server,
    'check_app_support',
    {
      title: 'Check what this app supports',
      description: 'Opens a test page that tries what this app allows Fitwell views to do (picture-in-picture, microphone, camera and so on). Only when the person asks to test or check app support.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: HOST_CHECK_VIEW_URI } },
    },
    async () => ({ content: [{ type: 'text' as const, text: 'The app check is open. The person taps Try on each item and can send the results here.' }] }),
  );
}
