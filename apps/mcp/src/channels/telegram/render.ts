// The coach's replies as Telegram messages: HTML-safe text, split under Telegram's 4,096-character limit, with Yes/No buttons on a confirmation.
import { MINI_APP_VIEWS, workoutStartQuery } from '../../app/views';
import type { CoachReply, ViewRequest } from '../types';
import type { InlineKeyboard } from './api';

export const MAX_TEXT = 4096;

export const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Everything is escaped, then only <b> and <i> (the coach's own tags, see the chat note) are let through, and only when they are balanced:
 * a stray or unclosed tag would make Telegram refuse the whole message, so a text with any such problem loses its tags instead.
 */
export function toHtml(raw: string): string {
  const escaped = escapeHtml(raw);
  const allowed = escaped.replace(/&lt;(\/?)(b|i)&gt;/g, '<$1$2>');
  const stack: string[] = [];
  for (const m of allowed.matchAll(/<(\/?)(b|i)>/g)) {
    if (!m[1]) stack.push(m[2]!);
    else if (stack.pop() !== m[2]) return escaped;
  }
  return stack.length ? escaped : allowed;
}

/** The text in pieces whose HTML fits one message: at paragraph breaks where it can, at line breaks, and in the middle of a line only as a last resort. */
export function splitHtml(raw: string, limit = MAX_TEXT): string[] {
  const out: string[] = [];
  const fits = (s: string) => toHtml(s).length <= limit;
  let current = '';
  const flush = () => {
    if (current.trim()) out.push(toHtml(current.trim()));
    current = '';
  };
  const add = (piece: string, sep: string) => {
    const joined = current ? current + sep + piece : piece;
    if (fits(joined)) current = joined;
    else {
      flush();
      current = piece;
    }
  };
  for (const para of raw.split(/\n{2,}/)) {
    if (fits(para)) {
      add(para, '\n\n');
      continue;
    }
    for (const line of para.split('\n')) {
      if (fits(line)) {
        add(line, '\n');
        continue;
      }
      // A line that is itself too long: cut it in pieces that cannot exceed the limit even when every character is escaped to its longest form (&amp;).
      for (let i = 0; i < line.length; i += 700) {
        flush();
        current = line.slice(i, i + 700);
      }
    }
  }
  flush();
  return out;
}

export interface Rendered {
  text: string;
  markup?: InlineKeyboard;
}

export const CONFIRM_YES = 'c:y:';
export const CONFIRM_NO = 'c:n:';

/** The address a view button opens: the Mini App page, for that view (and the exercise, for the lift view). */
export const viewUrl = (publicUrl: string, v: ViewRequest) => `${publicUrl}/app/view?v=${v.view}${v.query ? `&q=${encodeURIComponent(v.query)}` : ''}${v.start ? workoutStartQuery(v.start) : ''}`;

/** The words on a view's button: its own when it has them (the name of a workout), else the view's name and, for a lift, the exercise. */
export const viewLabel = (v: ViewRequest) => v.label ?? MINI_APP_VIEWS[v.view].label + (v.query ? `: ${v.query}` : '');

export function renderReply(reply: CoachReply, publicUrl = ''): Rendered[] {
  if (reply.type === 'text') {
    const parts = splitHtml(reply.text).map((text): Rendered => ({ text }));
    if (reply.views?.length && publicUrl) {
      // The buttons go under the last part, one to a row, each opening the Mini App on that view.
      const markup: InlineKeyboard = { inline_keyboard: reply.views.map((v) => [{ text: viewLabel(v), web_app: { url: viewUrl(publicUrl, v) } }]) };
      if (parts.length) parts[parts.length - 1]!.markup = markup;
      else parts.push({ text: 'Here you go.', markup });
    }
    return parts;
  }
  // A confirmation: the model's own sentence, then the real action (from the tool call, never from the model), then the buttons.
  const parts = splitHtml(reply.text);
  const actionLine = `<b>Will run:</b> <code>${escapeHtml(reply.action)}</code>`;
  const last = parts.pop();
  const text = last && `${last}\n\n${actionLine}`.length <= MAX_TEXT ? `${last}\n\n${actionLine}` : null;
  const markup: InlineKeyboard = { inline_keyboard: [[{ text: 'Yes', callback_data: `${CONFIRM_YES}${reply.id}` }, { text: 'No', callback_data: `${CONFIRM_NO}${reply.id}` }]] };
  if (text) return [...parts.map((t) => ({ text: t })), { text, markup }];
  return [...(last ? [...parts, last] : parts).map((t) => ({ text: t })), { text: `Do this?\n\n${actionLine}`, markup }];
}
