// Checks that the WhatsApp secrets belong together, before anything is pointed at the Worker: whatsapp:check
//   WHATSAPP_TOKEN=... WHATSAPP_PHONE_ID=... npm run whatsapp:check -w @fitwell/mcp
// Asks Meta for the number the token writes from. It prints the number's name and quality and nothing secret; "190" means the token is wrong or has
// expired (the temporary one from Meta's console lasts 24 hours: make a system user token for anything longer).
// Meta's console wants two things from here: the webhook address (<PUBLIC_URL>/channels/whatsapp) and the verify token you chose. This prints both.
import { WhatsAppApi, WhatsAppError } from '../src/channels/whatsapp/api';

const token = process.env.WHATSAPP_TOKEN;
const phoneId = process.env.WHATSAPP_PHONE_ID;
const publicUrl = (process.env.PUBLIC_URL ?? 'https://mcp.fitwell.fyi').replace(/\/$/, '');
if (!token || !phoneId) {
  console.error('Set WHATSAPP_TOKEN and WHATSAPP_PHONE_ID in the environment.');
  process.exit(1);
}
try {
  const info = await new WhatsAppApi(token, phoneId).phoneInfo();
  console.log(`The token works for ${info.verified_name ?? 'this number'} (${info.display_phone_number ?? 'no display number'}), quality ${info.quality_rating ?? 'unknown'}.`);
  console.log(`In Meta's console (WhatsApp, Configuration): the callback URL is ${publicUrl}/channels/whatsapp and the verify token is the one you chose; subscribe the "messages" field.`);
} catch (e) {
  if (e instanceof WhatsAppError && e.badToken) console.error('Meta does not accept that token: it is wrong or has expired.');
  else console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
}
