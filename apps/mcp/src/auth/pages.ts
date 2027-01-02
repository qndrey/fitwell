import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';
import { title, type PagePicture } from './pagePictures';
import { TURNSTILE_SCRIPT } from './turnstile';

export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// The paper style of the website: colours, shapes, the logo and the paper person beside the title (pagePictures.ts). No jokes in words, and nothing near what
// people type or agree to.
const STYLE = `
:root{color-scheme:light dark;--bg:#ebe5d8;--surface:#fffdf8;--field:#fffdf8;--text:#1f1d1a;--muted:#5d574f;--border:#cfc4b0;--btn:#b04f2f;--on-btn:#fffdf8;--tape:#dccb9cd9;--shade:0 1px 2px #4a37211f,3px 6px 14px #4a372124;--danger:#a32018}
@media (prefers-color-scheme:dark){:root{--bg:#2b2520;--surface:#3b342b;--field:#2b2520;--text:#f7f0e3;--muted:#cfc6b8;--border:#6a5f50;--btn:#ec9a76;--on-btn:#241f19;--tape:#8c7f63cc;--shade:0 1px 2px #0005,3px 6px 14px #0006;--danger:#ffb4a8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}
main{max-width:440px;margin:0 auto;grid-template-columns:minmax(0,1fr);padding:32px 16px calc(32px + env(safe-area-inset-bottom));display:grid;gap:16px}
h1{justify-self:start;font-size:1.5rem;font-weight:800;line-height:1.2;letter-spacing:-.02em;margin:0 0 4px;padding:6px 14px 8px;border-radius:3px 5px 4px 3px;background:var(--btn);color:var(--on-btn);box-shadow:var(--shade);transform:rotate(-1deg)}p{margin:0}.muted{color:var(--muted)}.small{font-size:.875rem}.error{color:var(--danger)}
.card{position:relative;background:var(--surface);border-radius:14px;padding:18px 16px 16px;display:grid;gap:12px;box-shadow:var(--shade)}
main>.brand{display:flex;align-items:center;font-size:1.5rem;font-weight:800;line-height:1;letter-spacing:-.02em;margin-bottom:-4px}.brand img{height:1.35em;width:auto;margin-right:-.07em}
.top{position:relative;display:grid;padding-right:92px}.top img{position:absolute;right:16px;bottom:-46px;height:146px;width:auto}
.top.wide{padding-right:132px}.top.wide img{right:8px;bottom:-26px;height:auto;width:128px}
@media (max-width:359px){h1{font-size:1.3rem}.top{padding-right:80px}.top img{right:4px}.top.wide{padding-right:104px}.top.wide img{right:0;width:104px;bottom:-24px}}
h1+.card::before{content:'';position:absolute;top:-11px;right:28px;width:84px;height:22px;background:var(--tape);transform:rotate(3deg);pointer-events:none}
label{display:grid;gap:6px}input[type=email],input[type=text],input[type=password]{font:inherit;font-size:1.1rem;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--field);color:var(--text);width:100%}
input.code{font-size:1.6rem;letter-spacing:.4em;text-align:center;font-variant-numeric:tabular-nums}
.check{display:flex;gap:10px;align-items:flex-start}.check input{width:22px;height:22px;margin-top:2px;flex:none}
button{font:inherit;min-height:48px;border-radius:12px;border:1px solid var(--border);background:var(--field);color:var(--text);cursor:pointer;padding:0 16px}
button:disabled{opacity:.5;cursor:not-allowed}
button.primary{background:var(--btn);border-color:var(--btn);color:var(--on-btn);font-weight:600}
.actions{display:grid;gap:8px}a{color:inherit}
.hp{position:absolute;left:-9999px;width:1px;height:1px;overflow:hidden}
form.stack{display:grid;gap:16px}fieldset{border:0;margin:0;padding:0;min-width:0;display:grid;gap:8px}legend{padding:0;margin-bottom:8px}
.choice{display:flex;gap:12px;align-items:flex-start;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--field);cursor:pointer}
.choice input{width:22px;height:22px;margin:2px 0 0;flex:none}.choice span{display:grid;gap:2px;min-width:0}
.choice:has(input:checked){border-color:var(--btn);box-shadow:0 0 0 1px var(--btn)}
select{font:inherit;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--field);color:var(--text);width:100%}
input[type=checkbox]{accent-color:var(--btn)}input:focus-visible,select:focus-visible,button:focus-visible{outline:3px solid var(--btn);outline-offset:2px}
`;

/** A page with a nonce-based CSP: no external resources, no framing, inline style/script only with the nonce. */
export function page(title: string, body: string, opts: { script?: string; status?: number; headers?: Headers; turnstile?: boolean } = {}): Response {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="referrer" content="no-referrer"><title>${escape(title)}</title><style nonce="${nonce}">${STYLE}</style></head>
<body><main><div class="brand" role="img" aria-label="Fitwell"><img src="/logo.svg" alt="" width="460" height="484"><span aria-hidden="true">itwell</span></div>${body}</main>${opts.turnstile ? `<script src="${TURNSTILE_SCRIPT}" async defer></script>` : ''}${opts.script ? `<script nonce="${nonce}">${opts.script}</script>` : ''}</body></html>`;
  const headers = new Headers(opts.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  // No form-action: the final redirect after a form post goes to the client's callback on another origin.
  // Only the page with the robot check also lets Cloudflare's challenge script and frame load.
  const cf = opts.turnstile ? 'https://challenges.cloudflare.com' : '';
  headers.set('Content-Security-Policy', `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'${cf ? ` ${cf}` : ''}; connect-src 'self'${cf ? ` ${cf}` : ''}; img-src 'self'; ${cf ? `frame-src ${cf}; ` : ''}base-uri 'none'; frame-ancestors 'none'`);
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Cache-Control', 'no-store');
  return new Response(html, { status: opts.status ?? 200, headers });
}

const PRIVACY_SUMMARY =
  'Fitwell stores the food, workout and body data you share with it, which is health data, to track it for you and show it back to you. ' +
  "It is stored in the EU and never sold. Your assistant's company, such as OpenAI or Anthropic, handles what passes through the chat, and friends see only what you choose to share. You can export or delete it at any time.";

export function emailPage(d: ConsentDescription, handle: string, opts: { email?: string; error?: string; turnstileSiteKey?: string } = {}): string {
  const who = d.clientDomain ? `${escape(d.clientName)} (${escape(d.clientDomain)})` : `${escape(d.clientName)} <span class="muted small">(name not verified)</span>`;
  return `
${title('Sign in to Fitwell', 'door')}
<div class="card">
  <p><strong>${who}</strong> wants to use your Fitwell account. Access goes to <strong>${escape(d.redirectHost)}</strong>.</p>
  ${d.redirectIsLoopback ? '<p class="error small"><strong>This sends access to an app on this computer.</strong> Continue only if you just started signing in from it.</p>' : ''}
</div>
<form method="post" class="card">
  <input type="hidden" name="handle" value="${escape(handle)}">
  <label for="email">Your email</label>
  <input id="email" type="email" name="email" autocomplete="email" required maxlength="254" value="${escape(opts.email ?? '')}" autofocus>
  <div class="check"><input id="consent" type="checkbox" name="consent" value="yes" required aria-describedby="consent-text">
    <label for="consent" class="small" id="consent-text">${PRIVACY_SUMMARY} I am 18 or older and I agree to this.</label>
  </div>
  <p class="small"><a href="/privacy" target="_blank" rel="noopener">Privacy notice</a></p>
  ${opts.turnstileSiteKey ? `<div class="cf-turnstile" data-sitekey="${escape(opts.turnstileSiteKey)}"></div>` : ''}
  ${opts.error ? `<p class="error small" role="alert">${escape(opts.error)}</p>` : ''}
  <div class="actions">
    <button class="primary" name="step" value="email">Email me a sign-in code</button>
    <button name="step" value="deny" formnovalidate>Cancel</button>
  </div>
</form>
<p class="muted small">No password: we email you a code. New here? Your account is created when you enter the code.</p>`;
}

/** After the email step. Polls for the link being opened (in any browser) while the code can be typed here. */
export function codePage(handle: string, loginId: string, email: string, error?: string): { body: string; script: string } {
  const body = `
${title('Check your email', 'box')}
<form method="post" class="card" id="code-form">
  <p>A 6-digit code and a link are on their way to <strong>${escape(email)}</strong>. They expire in 10 minutes.</p>
  <input type="hidden" name="handle" value="${escape(handle)}">
  <input type="hidden" name="login" value="${escape(loginId)}">
  <label for="code">Code</label>
  <input id="code" class="code" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required autofocus>
  ${error ? `<p class="error small" role="alert">${escape(error)}</p>` : ''}
  <div class="actions"><button class="primary" name="step" value="code">Continue</button></div>
</form>
<p class="muted small" id="wait" aria-live="polite">Opened the link in this browser? This page continues by itself. On another device, type the code instead.</p>
<p class="muted small">No email after two minutes? Check your spam folder. On shared Wi-Fi only a few new people can sign up each hour, so try another connection. Wrong address? Close this window and start signing in again from your agent.</p>`;
  const script = `
const f=document.getElementById('code-form');
const body=new URLSearchParams({step:'poll',handle:f.handle.value,login:f.login.value});
let tries=0;
async function poll(){
  if(++tries>200)return;
  try{
    const r=await fetch('/authorize',{method:'POST',body,headers:{'content-type':'application/x-www-form-urlencoded'},credentials:'same-origin'});
    const j=await r.json();
    if(j.redirectTo){document.getElementById('wait').textContent='Signed in. Returning…';location.href=j.redirectTo;return}
    if(j.expired){document.getElementById('wait').textContent='This sign-in expired. Start again from your agent.';return}
  }catch(e){}
  setTimeout(poll,3000);
}
setTimeout(poll,3000);`;
  return { body, script };
}

export function messageBody(heading: string, text: string, picture: PagePicture): string {
  return `${title(escape(heading), picture)}<div class="card"><p>${escape(text)}</p></div>`;
}

const CHAT_TERMS_AI = `  <p><strong>The chat coach:</strong> in a chat app (Telegram) you talk to an AI, not a person. It can be wrong, so look at what it logs or plans. It asks before it changes or removes something that matters, but you are responsible for what you confirm. It only helps with food, training and progress, and it answers up to a fair amount per day; after that it stops until the next day. Chat apps are other companies' services, under their own terms. We may stop the chat coach, or limit it further, at any time.</p>`;
const CHAT_KEEP_AI = `  <p><strong>Chat apps (Telegram):</strong> if you connect a chat app, you can also talk to the Fitwell coach there, and the above applies to what you do there as well. In addition we keep: which chat account is connected to your Fitwell account (the app's own id for you, the name the app shows, when you connected it and when you last wrote), and whether you want reminders there; the one-time codes that connect a chat (stored only as hashes, for 15 minutes or until used, or for 10 minutes when you connect by email code, together with the address you typed and a record of codes sent to it or to your chat for one hour, to limit repeated attempts); the numbers of messages the chat app already delivered (no content), for 7 days, so that a message is handled once; your recent conversation with the coach (up to 40 messages: what you wrote, the transcript of voice notes, the coach's replies and the results of the lookups it made for you, which can include your food log, goals, plans and profile); and for each day how many messages the coach answered for you, how many tokens they used and what they cost, to apply a fair daily limit and to see what the service costs. A photo you send is used only while the coach answers and is not kept; a voice note is turned into text by Cloudflare Workers AI and the audio is not kept. Reminders and a morning check-in by chat are sent only if you ask for them, contain your own numbers, and stop with /stop.</p>`;
const CHAT_WHERE_AI = `  <p><strong>Where your chat goes:</strong> to answer, the text of your messages, the photos you send, the transcripts of voice notes and the Fitwell data the coach needs to read or change for you (your logs, plans, goals and profile, including allergies and other health data) are sent to Anthropic, which runs the AI model, and which processes them outside the EU, under its own terms and privacy policy. Fitwell itself does not use it to train anything. The messages travel through Telegram, which handles them under its own privacy policy; chats with a bot are not end-to-end encrypted. The conversation is stored in the same EU region as your other data. By connecting a chat app you consent to this, including the transfer of your health data to Anthropic outside the EU; you can withdraw by sending /unlink, and you can use Fitwell in Claude or ChatGPT without any of it.</p>`;
const CHAT_HOW_LONG_AI = `  <p><strong>How long, in chat:</strong> your conversation with the coach is erased 2 days after your last message, at once when you disconnect the chat with /unlink (if no other chat app is connected) and when you delete your account, which also removes the rest of what is described in this section. The daily counts are kept until you delete your account.</p>`;

// With no AI in the chat (the default, COACH_AI off) the bot is a companion: it sends reminders and summaries, shows the person's own data and runs fixed
// commands. These say exactly that, so the notice never claims a data flow that does not happen.
const CHAT_TERMS_BOT = `  <p><strong>The chat bot:</strong> in a chat app (Telegram) Fitwell can send you the reminders and summaries you ask for, show you your own data and run a few fixed commands. It does not hold a conversation and it is not an AI. It only shows what is in your account, which can be wrong if what was entered was wrong. Chat apps are other companies' services, under their own terms. We may stop the bot, or change what it does, at any time.</p>`;
const CHAT_KEEP_BOT = `  <p><strong>Chat apps (Telegram):</strong> if you connect a chat app, the above applies to what you do there as well. In addition we keep: which chat account is connected to your Fitwell account (the app's own id for you, the name the app shows, when you connected it and when you last wrote), and whether you want reminders there; the one-time codes that connect a chat (stored only as hashes, for 15 minutes or until used, or for 10 minutes when you connect by email code, together with the address you typed and a record of codes sent to it or to your chat for one hour, to limit repeated attempts); and the numbers of messages the chat app already delivered (no content), for 7 days, so that a message is handled once. Reminders and a morning check-in by chat are sent only if you ask for them, contain your own numbers, and stop with /stop. The bot does not read free text, photos or voice notes and keeps none of them.</p>`;
const CHAT_WHERE_BOT = `  <p><strong>Where your chat goes:</strong> what you send the bot (a command) is handled by Fitwell's own code. <strong>Nothing you write to the bot is sent to an AI model or to any AI provider.</strong> The messages travel through Telegram, which handles them under its own privacy policy; chats with a bot are not end-to-end encrypted. The reminders and the data the bot shows you (your own numbers, which can include health data) are sent to you through Telegram. By connecting a chat app you consent to that; you can withdraw by sending /unlink. If an AI coach is ever switched on in chat, this notice will say so and describe it before it applies to you.</p>`;
const CHAT_HOW_LONG_BOT = `  <p><strong>How long, in chat:</strong> the link between your chat account and your Fitwell account is kept until you send /unlink or delete your account, which also removes the rest of what is described in this section. The bot keeps no conversation.</p>`;

export function supportBody(contact: string): string {
  return `
<h1>Fitwell support</h1>
<div class="card">
  <p>Questions, something broken, a sign-in code that stopped working, or you want your data exported or erased? Write to <strong>${escape(contact)}</strong>. Andrii Balokha, who runs Fitwell, reads it, usually within a few days.</p>
  <p><strong>New here?</strong> Add the Fitwell connector in Claude or ChatGPT and sign in with your email: your account is created when you type the code we send.</p>
  <p><strong>On your own:</strong> ask your agent to export your data (export_my_data) or delete your account (delete_my_account) at any time.</p>
  <p class="small"><a href="/privacy">Privacy notice</a> · <a href="/terms">Terms of service</a> · <a href="https://fitwell.fyi">About Fitwell</a></p>
</div>`;
}

export function termsBody(contact: string, chatAi = true, ownKeys = false): string {
  const chatTerms = !chatAi && ownKeys ? CHAT_TERMS_BOT.replace('It does not hold a conversation and it is not an AI.', 'It does not hold a conversation and it is not an AI, unless you add your own Anthropic API key (/key): then it is an AI that runs on your key, it can be wrong, so look at what it logs or plans, and Anthropic bills you for its use.') : chatAi ? CHAT_TERMS_AI : CHAT_TERMS_BOT;
  return `
<h1>Terms of service</h1>
<div class="card">
  <p><strong>What Fitwell is:</strong> a connector that lets an AI assistant (Claude, ChatGPT) log your food, plan meals, build and run workouts and show your progress. Fitwell is in early access and open to anyone. It is run by one person, Andrii Balokha, not a company with a support team.</p>
  <p><strong>Who runs Fitwell:</strong> Fitwell is operated by Andrii Balokha, an individual developer. "Fitwell" is the product name, not a company.</p>
  <p><strong>Not medical advice:</strong> calorie and macro targets, training suggestions and weekly reviews are general guidance, estimated from what you enter. They are not medical, dietary or other professional advice, and nothing in Fitwell diagnoses or treats anything. Talk to a doctor or a dietitian before big changes to your diet or training, and if you have a medical condition, an eating disorder, or are pregnant. Stop exercising if something hurts. Food data comes from public databases and from you, and can be wrong: check allergens on the package.</p>
  <p><strong>Age:</strong> Fitwell is for people aged 18 and over.</p>
  <p><strong>Your account:</strong> you sign in with your own email address, and you are responsible for what is done with your account. Use Fitwell lawfully, do not try to break it, get around its limits, or reach anyone else's data, and do not use it to send messages or friend requests to people who would not want them. We may refuse or end access to anyone who breaks these terms or abuses the service.</p>
${chatTerms}
  <p><strong>Your data:</strong> it stays yours. Fitwell stores it only to run the service for you, as described in the <a href="/privacy">privacy notice</a>. You can export it (export_my_data) or erase it together with your account (delete_my_account) at any time.</p>
  <p><strong>The service:</strong> Fitwell is provided as it is, without promises that it will always be available, error-free or kept in its current form. Features and limits can change, and the service can be changed or stopped; if that happens we will give you a chance to export your data first where we can.</p>
  <p><strong>Liability:</strong> to the extent the law allows, Fitwell and its owner are not liable for indirect or consequential loss, or for any decision you make from the numbers and suggestions it shows. Nothing here limits rights you have by law that cannot be limited, or liability for intent or gross negligence.</p>
  <p><strong>Changes:</strong> if these terms change in a way that matters, the new version is posted here and the date below is updated. Using Fitwell after that means you accept it.</p>
  <p><strong>Contact:</strong> ${escape(contact)}</p>
  <p class="muted small">Last updated 2 January 2027.</p>
</div>`;
}

// A person's own API key (T9a): present in the notice only on a server that can store one. It changes what the bot-only text says, because with a key the chat
// does reach an AI model, on the person's own Anthropic account.
const CHAT_OWN_KEY = `  <p><strong>Your own API key:</strong> you may add your own Anthropic API key (send /key in the chat; it is entered on a page of ours, never in the chat). With a key, the coach answers you in the chat on your own Anthropic account and under your own terms with Anthropic, which bills you for it: the text of your messages, the photos you send, the transcripts of voice notes and the Fitwell data the coach needs to read or change for you (including health data) are sent to Anthropic, which processes them outside the EU. We store the key encrypted, show only its last four characters, use it only for your coach, and remove it when you send /key remove or delete your account. We count the tokens used on it but do not limit or charge for them. With a key, your conversation is kept for 2 days after your last message, in the same EU region as your other data, and erased then or at once with /unlink. If you paste a key into the chat by mistake, the bot deletes the message and you should revoke the key in Anthropic's console. By adding a key you consent to this, including the transfer of your health data to Anthropic outside the EU; you can withdraw by removing it.</p>`;

// WhatsApp (W2): present in the notice only on a server where it is set up. The phone number is the person's id there, and Meta carries the messages.
const CHAT_WHATSAPP = `  <p><strong>WhatsApp:</strong> if you connect WhatsApp, we keep your phone number as the id of your chat (instead of a Telegram id), with the same other things as above, and delete it when you send "unlink" or delete your account. Your messages travel through WhatsApp's Business Platform, which Meta hosts: they are handled under Meta's own terms and privacy policy, and WhatsApp's end-to-end encryption does not reach a business account, so Meta can process them. Fitwell may write to you first only within 24 hours of your last message there. A button for a chart, a meal plan or a workout opens a page of ours in your phone's browser; the button's address carries a signed pass for your number that works for three hours and stops when you send "unlink", and the page asks nothing of Telegram or any other third party. Everything above about what is sent to an AI model applies to WhatsApp in the same way.</p>`;

export function privacyBody(contact: string, chatAi = true, ownKeys = false, whatsapp = false): string {
  // Without a server AI, what the bot-only paragraphs say is true only until someone adds a key of their own.
  const keep = !chatAi && ownKeys ? CHAT_KEEP_BOT.replace('The bot does not read free text, photos or voice notes and keeps none of them.', 'Without your own API key the bot does not read free text, photos or voice notes and keeps none of them; with one, see "Your own API key" below.') : chatAi ? CHAT_KEEP_AI : CHAT_KEEP_BOT;
  const where = !chatAi && ownKeys ? CHAT_WHERE_BOT.replace('<strong>Nothing you write to the bot is sent to an AI model or to any AI provider.</strong>', '<strong>Unless you add your own API key (see below), nothing you write to the bot is sent to an AI model or to any AI provider.</strong>') : chatAi ? CHAT_WHERE_AI : CHAT_WHERE_BOT;
  const howLong = !chatAi && ownKeys ? CHAT_HOW_LONG_BOT.replace('The bot keeps no conversation.', 'Without your own API key the bot keeps no conversation.') : chatAi ? CHAT_HOW_LONG_AI : CHAT_HOW_LONG_BOT;
  return `
<h1>Privacy notice</h1>
<div class="card">
  <p><strong>Who is responsible:</strong> Fitwell is operated by Andrii Balokha, an individual developer, who decides how your data is used. Contact: the address below.</p>
  <p><strong>What:</strong> your email address, and what you choose to share through your AI agent (Claude, ChatGPT): your profile (time zone, sex, birth year, height, weight, activity level, equipment, diet preferences and allergies) and goals; the foods you log and your own foods; recipes, meal plans and shopping-list ticks; workouts, workout templates and exercise notes; injuries or limitations you ask it to remember (a body area, your own words, what to avoid and the dates), used only to flag exercises for you and never shown to friends; weigh-ins, body measurements, sleep, steps, water and creatine; the short written reviews of a week or month that your agent saves for you. This includes health data. For sign-in we also record the email address, IP address and time of each request for a code. We also note when Fitwell first offered you its setup, so it is offered only once. If you connect with friends, we keep who is connected to whom (a friend request is stored with the email address it was sent to for up to 30 days, or the nickname you gave, and the other person sees it when they next ask), the optional nickname you chose (unique, shown to friends instead of your email address), what you choose to share with each friend (workouts, consistency, templates, body: each a separate choice, none by default) and a record of when you granted or withdrew each choice, the workout templates and recipes you send to a friend until they answer or 30 days pass (a copy only they can accept), the kudos you give or get, and the challenges you join (your name or nickname and the number of days that counted, shown to the others in it, and one results email when it closes). Training programs you create are kept like your workout templates. If you join a household with friends, we keep who is in it, your portion, the meal plans and shopping ticks the household shares (names of meals are shown to the other members), and the invitations until they are answered; the other members never see your goals, allergies, dislikes, food log or what you ate. A friend sees only what you shared, as counts and names (never weights or notes, and weight only if you share body with them). If you turn on email digests we keep that choice and a secret for the unsubscribe link, and a note of which digest was sent so each goes out once; the emails go to the address you signed in with and contain your own numbers.</p>
  <p><strong>Why:</strong> only to store it and show it back to you (tracking, plans, progress); the sign-in records are used only to limit repeated attempts; your account is created only after you type the code we emailed or open its link, so an address nobody confirms never becomes an account; what you share with friends is shown only to the friend you chose, only for the kinds you chose, and stops when you withdraw it or remove the friend; a friend who coaches you sees whether each workout they assigned was done, and only if you chose so, its sets, effort and notes and your daily calorie and macro totals (never what you ate), and that stops when you change the choice or end the coaching; email digests are sent only if you ask for them and have an unsubscribe link. Legal basis: your explicit consent, given at sign-in and again each time you connect, share or turn a digest on.</p>
  <p><strong>Where:</strong> Cloudflare (D1 database restricted to the EU). Sign-in, digest and challenge emails are sent through Resend (email delivery), which sees the recipient address and the message; sign-in sessions use Cloudflare's global storage, holding no health data. The sign-in form may run Cloudflare Turnstile, a robot check that sees your browser and IP address and sets no tracking cookies. Food lookups send only search words or barcodes to Open Food Facts. A scanned barcode is read on your device; no picture from the camera is kept or sent.</p>
${keep}
${where}
${whatsapp ? CHAT_WHATSAPP : ''}
${ownKeys ? CHAT_OWN_KEY : ''}
${howLong}
  <p><strong>How long:</strong> your data is kept until you delete it: one item at a time (delete_item), or everything with your account. Sign-in records are deleted after 30 days. The sign-in of your agent stays valid while you use Fitwell and expires after 60 days without use. A link for importing a backup works for 30 minutes. Recent Open Food Facts results are cached for up to 7 days, without any link to you.</p>
  <p><strong>Not done:</strong> no ads, no analytics, no selling or sharing, no AI training by Fitwell.</p>
  <p><strong>Your rights:</strong> ask your agent to export your data (export_my_data) or delete your account (delete_my_account) at any time; deleting erases everything immediately and signs you out everywhere. You can also withdraw consent or ask questions by email.</p>
  <p><strong>Contact:</strong> ${escape(contact)}</p>
</div>`;
}
