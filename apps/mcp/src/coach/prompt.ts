import { SERVER_INSTRUCTIONS } from '../instructions';
import chat from '../instructions/chat.md';

/** The fixed system prompt: identical for every person and turn, so it is cached. */
export const COACH_SYSTEM = `${SERVER_INSTRUCTIONS}\n\n${chat.trim()}`;

/** What one chat app can show; the coach is told so it never promises what is not there. */
export interface Capabilities {
  /** 'miniapp': a button opens the view inside the app; 'link': a link to it; 'none': nothing opens. */
  views: 'miniapp' | 'link' | 'none';
  buttons: boolean;
  /** How the app formats text, so the coach does not write markup it cannot show. */
  format: 'html' | 'whatsapp' | 'plain';
}

export interface TurnNote {
  channel: 'telegram' | 'whatsapp' | 'imessage';
  now: Date;
  timeZone: string;
  capabilities: Capabilities;
  /** Where the person can reach a human; named when they ask for one. */
  contact?: string;
}

/** The note that goes after the cached part on every turn: it changes with the clock, so it must not be in the system prompt. */
export function turnContext(n: TurnNote): string {
  let local: string;
  try {
    local = new Intl.DateTimeFormat('en-GB', { timeZone: n.timeZone, dateStyle: 'full', timeStyle: 'short' }).format(n.now);
  } catch {
    local = n.now.toISOString();
  }
  const views = { miniapp: 'A view can be opened in the app with a button: offer it when it helps.', link: 'A view can be shared as a link: offer it when it helps.', none: 'No view can be opened in this app: describe what matters instead.' }[n.capabilities.views];
  const format = { html: 'Write plain text; use <b> and <i> only if needed.', whatsapp: 'Write plain text; *bold* and _italic_ only if needed.', plain: 'Write plain text with no formatting characters at all.' }[n.capabilities.format];
  return [
    `Chat note: the person is writing in ${n.channel}. Their local time is ${local} (${n.timeZone}).`,
    views,
    n.capabilities.buttons ? 'Yes/no and short choices can be shown as buttons.' : 'There are no buttons: ask choices in words.',
    format,
    n.contact ? `If they ask for a human, give ${n.contact}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}
