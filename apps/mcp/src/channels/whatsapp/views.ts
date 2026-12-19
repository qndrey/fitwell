// The views (dashboard, meal plan, workout player) on WhatsApp, which has no Mini App: each becomes a message with one button that opens the same page in
// the phone's browser. The button's address carries a pass signed for this person and valid for a few hours (src/app/viewLink.ts).
import { signViewLink, withPass } from '../../app/viewLink';
import { viewLabel, viewUrl } from '../telegram/render';
import type { ViewRequest } from '../types';
import type { WhatsAppApi } from './api';

export interface ViewLinks {
  /** PUBLIC_URL: where the page is served. */
  publicUrl: string;
  /** The secret the passes are signed with (WHATSAPP_APP_SECRET). */
  secret: string;
}

/** The words on every link button. */
export const OPEN = 'Open';

/** One message with a button for each view, after the text they belong to. Nothing when links are not set up or there are no views. */
export async function sendViews(api: WhatsAppApi, to: string, views: ViewRequest[], links: ViewLinks | undefined): Promise<void> {
  if (!links?.publicUrl || !links.secret || !views.length) return;
  const pass = await signViewLink({ channel: 'whatsapp', externalId: to }, links.secret);
  for (const v of views) await api.sendLink(to, viewLabel(v).slice(0, 1024), OPEN, withPass(viewUrl(links.publicUrl, v), pass));
}
