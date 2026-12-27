import type { App } from '@modelcontextprotocol/ext-apps';

/** False in the Telegram Mini App, which has no model behind it: a view then leaves out what talks to one. */
export const hasChat = (app: App) => (app.getHostContext() as { fitwellChat?: boolean } | undefined)?.fitwellChat !== false;
