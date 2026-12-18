// The coach's replies as WhatsApp messages: text split under WhatsApp's 4,096-character limit, and Yes/No buttons on a confirmation.
// WhatsApp writes bold as *bold* and italic as _italic_; the coach is told to (src/coach/prompt.ts), and anything left over from the other apps is converted.
import type { CoachReply } from '../types';
import type { ReplyButton } from './api';

export const MAX_TEXT = 4096;
export const CONFIRM_YES = 'c:y:';
export const CONFIRM_NO = 'c:n:';
/** Short on purpose: the whole action is in the message before it (a button message holds only 1,024 characters, an action can be longer). */
export const CONFIRM_QUESTION = 'Go ahead with this?';

/** `<b>` and `<i>` (what the coach writes in Telegram) become WhatsApp's marks, `**x**` (Markdown) too; any other tag is removed and entities are plain characters. */
export function toWhatsApp(raw: string): string {
  return raw
    .replace(/<\/?(b|strong)>/gi, '*')
    .replace(/<\/?(i|em)>/gi, '_')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** The text in pieces that fit one message: at paragraph breaks where it can, at line breaks, and in the middle of a line only as a last resort. */
export function splitText(raw: string, limit = MAX_TEXT): string[] {
  const text = toWhatsApp(raw).trim();
  if (!text) return [];
  const out: string[] = [];
  let current = '';
  const flush = () => {
    if (current.trim()) out.push(current.trim());
    current = '';
  };
  const add = (piece: string, sep: string) => {
    const joined = current ? current + sep + piece : piece;
    if (joined.length <= limit) current = joined;
    else {
      flush();
      current = piece;
    }
  };
  for (const para of text.split(/\n{2,}/)) {
    if (para.length <= limit) {
      add(para, '\n\n');
      continue;
    }
    for (const line of para.split('\n')) {
      if (line.length <= limit) {
        add(line, '\n');
        continue;
      }
      for (let i = 0; i < line.length; i += limit) {
        flush();
        current = line.slice(i, i + limit);
      }
    }
  }
  flush();
  return out;
}

export type Outgoing = { kind: 'text'; text: string } | { kind: 'buttons'; text: string; buttons: ReplyButton[] };

/** What to send for a reply, in order. Views are not offered here (there is no Mini App in WhatsApp): the connector leaves them out. */
export function renderReply(reply: CoachReply): Outgoing[] {
  if (reply.type === 'text') return splitText(reply.text).map((text): Outgoing => ({ kind: 'text', text }));
  // The model's own sentence, then the real action (always shown, whole), then the question with its two buttons.
  const lead = reply.text.trim() ? `${reply.text.trim()}\n\n` : '';
  const parts = splitText(`${lead}*Will run:* ${reply.action}`).map((text): Outgoing => ({ kind: 'text', text }));
  parts.push({ kind: 'buttons', text: CONFIRM_QUESTION, buttons: [{ id: `${CONFIRM_YES}${reply.id}`, title: 'Yes' }, { id: `${CONFIRM_NO}${reply.id}`, title: 'No' }] });
  return parts;
}
