// One-time (and after any change below): points the Telegram bot at the Worker and sets its commands and descriptions.
//   1. Make the bot with @BotFather (/newbot) and set its picture there (/setuserpic). In BotFather's /setprivacy leave group privacy on: the coach is for private chats only.
//      Its name is set below; its privacy policy link is the /privacy command, which every chat can use.
//   2. wrangler secret put TELEGRAM_BOT_TOKEN        (the token BotFather gave)
//      wrangler secret put TELEGRAM_WEBHOOK_SECRET   (any long random string: openssl rand -hex 32)
//   3. TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... npm run telegram:setup -w @fitwell/mcp
// COACH_AI=on in the environment of this script writes the description of a bot with a coach; leave it out for the default (no AI).
// COACH_KEYS=on adds the /key command (people's own API keys); set it when the Worker has KEY_ENCRYPTION_KEY.
// Needs a deployed Worker at PUBLIC_URL (default https://mcp.fitwell.fyi): Telegram only calls public https addresses.
import { TelegramApi } from '../src/channels/telegram/api';

const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const publicUrl = (process.env.PUBLIC_URL ?? 'https://mcp.fitwell.fyi').replace(/\/$/, '');
if (!token || !secret) {
  console.error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET in the environment.');
  process.exit(1);
}
if (secret.length < 24 || !/^[A-Za-z0-9_-]+$/.test(secret)) {
  console.error('TELEGRAM_WEBHOOK_SECRET must be at least 24 characters of A-Z a-z 0-9 _ - (Telegram allows nothing else).');
  process.exit(1);
}

const api = new TelegramApi(token);
const me = await api.getMe();
await api.setWebhook(`${publicUrl}/channels/telegram`, secret);
await api.setName('Fitwell Coach');
await api.setCommands([
  { command: 'today', description: 'Today so far, plan and training' },
  { command: 'week', description: 'How your week is going' },
  { command: 'streak', description: 'Your streaks' },
  { command: 'dashboard', description: 'Progress charts' },
  { command: 'workout', description: 'Start a saved workout' },
  { command: 'water', description: 'Add water, e.g. /water 250' },
  { command: 'help', description: 'What I can do' },
  { command: 'stop', description: 'Pause reminders' },
  { command: 'unlink', description: 'Disconnect this chat' },
  { command: 'privacy', description: 'How your data is used' },
  // Only when the Worker has KEY_ENCRYPTION_KEY: run this script with COACH_KEYS=on then.
  ...(process.env.COACH_KEYS === 'on' ? [{ command: 'key', description: 'Use your own Anthropic API key' }] : []),
]);
// What the bot says about itself follows COACH_AI: with it on (and ANTHROPIC_API_KEY set on the Worker) it is a coach you write to; otherwise a companion.
const ai = (process.env.COACH_AI as string | undefined) === 'on';
await api.setDescription(
  ai
    ? "Your Fitwell coach: log food and workouts by text, get today's plan and see how your week is going. You need a Fitwell account; link this chat from Claude."
    : 'Your Fitwell companion: reminders and summaries, and your day, week and charts one tap away. It shows what is in your Fitwell account (set it up in Claude or ChatGPT). You need a Fitwell account.',
);
await api.setShortDescription(ai ? 'Your Fitwell coach: food, training and progress.' : 'Your Fitwell reminders, summaries and charts.');
console.log(`Done: @${me.username} now sends its updates to ${publicUrl}/channels/telegram`);
