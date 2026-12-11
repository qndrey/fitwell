// Whether the chat apps have an AI at all. Off unless COACH_AI is exactly "on": the bot then only sends reminders and summaries, shows the person's own
// data and runs a few fixed commands, with no model, no API key and nothing sent to an AI provider. Turning it on later is one setting (and the key).
export const aiOn = (env: { COACH_AI?: string }): boolean => env.COACH_AI === 'on';

/** The reply the conversation gives, as a backstop, if a message reaches it while the AI is off. */
export const AI_OFF_REPLY = 'The chat coach is switched off. /today, /week and /dashboard still work, and Claude or ChatGPT can do the rest.';
