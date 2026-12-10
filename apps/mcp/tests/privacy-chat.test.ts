// The privacy notice and terms say what the chat coach really does (T8). These keep the promises in step with the code: a processor, a retention
// period or a command that is named in the notice must not be dropped by a later edit without someone noticing.
import { describe, expect, it } from 'vitest';
import { privacyBody, termsBody } from '../src/auth/pages';
import { HISTORY_IDLE_MS } from '../src/coach/conversation';
import { INBOX_KEEP_MS, LINK_TOKEN_TTL_MS } from '../src/data/channels';

const privacy = privacyBody('hello@fitwell.test').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const terms = termsBody('hello@fitwell.test').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the privacy notice', () => {
  it('names where a chat goes: the model, the chat app and speech to text, and that it leaves the EU', () => {
    for (const word of ['Anthropic', 'Telegram', 'Workers AI', 'outside the EU', 'not end-to-end encrypted', 'health data']) expect(privacy, word).toContain(word);
  });

  it('asks for consent for that, and says how to withdraw it', () => {
    expect(privacy).toContain('you consent to this');
    expect(privacy).toContain('/unlink');
  });

  it('keeps its promises about how long: two days of conversation, the same as the code', () => {
    expect(HISTORY_IDLE_MS).toBe(48 * 3_600_000);
    expect(privacy).toContain('erased 2 days after your last message');
    expect(INBOX_KEEP_MS).toBe(7 * 86_400_000);
    expect(privacy).toContain('for 7 days');
    expect(LINK_TOKEN_TTL_MS).toBe(15 * 60_000);
    expect(privacy).toContain('15 minutes');
  });

  it('still says Fitwell does not train AI or sell data', () => {
    expect(privacy).toContain('no AI training by Fitwell');
    expect(privacy).toContain('no ads, no analytics, no selling or sharing');
  });
});

describe('the terms', () => {
  it('say the chat coach is an AI that can be wrong, is limited per day, and is not a person', () => {
    expect(terms).toContain('an AI, not a person');
    expect(terms).toContain('It can be wrong');
    expect(terms).toContain('fair amount per day');
    expect(terms).toContain('10 December 2026');
  });
});
