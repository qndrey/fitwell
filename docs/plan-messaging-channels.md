# Plan: the Fitwell coach in Telegram, WhatsApp and iMessage

10 Dec 2026. The goal is to talk to the Fitwell coach in a messaging app instead of a native app. Telegram comes first, then WhatsApp, then iMessage.

Paths are relative to `apps/mcp/`.

**Where this stands (11 Dec 2026): the chat AI is off by default (T12).** The bot is a companion: reminders, summaries, your data on request, no model. Everything about the AI coach (T1, T2, T5, T9, T10, the limits and evals in T8) is built and tested but dormant until `COACH_AI=on`. Read T12 first.

**Why do this:**
- The coach can **text first**: morning plans, "you haven't logged lunch", a streak at risk. Claude chat can't do that.
- Logging gets faster: snap a meal photo, send a voice note.
- No app-store work.

**What it changes:**
- **Who pays for the model.** In Claude, the person's subscription runs the model. In a messaging app, the Worker calls the Claude API and we pay for every message.
  - Estimate per active user per month, for someone who logs 4 to 5 meals a day, trains 3 times a week and asks one other question a day: about $15 to $18 on Sonnet 5.5 alone (most messages find a cold cache and pay to write the whole tool list again), about $1 on Haiku 5.5 alone, about $2 to $5 with routing (T10). Opus 5.5 alone would be several times the Sonnet figure.
  - So usage caps and cost logging are part of Phase 1, not an afterthought.
- **The web surface.** The views (dashboard, workout and the rest) don't render in messages. Telegram can show them in a Mini App, a web page that opens inside Telegram, and iMessage can show them as links. Both mean serving the views as web pages again (decision 1).

**Not in scope:**
- A native app.
- Accounts without an email address. The coach stays invite-only, and every chat account is linked to an existing Fitwell account.
- Group chats.

---

## How it fits together

```
Telegram / WhatsApp / iMessage gateway
        │  webhook (checked: secret header / signature)
        ▼
src/channels/<channel>/webhook.ts ── reply 200 at once; skip repeats (channel_inbox)
        │  hand over to the person's conversation
        ▼
Conversation Durable Object (one per linked person, EU jurisdiction)
        │  waits ~1.5 s to batch a burst of messages, handles one turn at a time, keeps recent history
        ▼
src/coach/loop.ts ── Claude API (Messages, manual tool loop)
        │  tool calls
        ▼
src/coach/tools.ts ── MCP client connected in-process to createServer(user)
        │                (the tools Claude uses, filtered for chat: 94 of the server's)
        ▼
D1 (unchanged data model)                    src/coach/render.ts ── one reply → each app's own format
```

**Principles:**
1. **One coach, many connectors.** Everything above the webhook line is shared. A connector does four things:
   - parses incoming messages into a `ChannelMessage`: person, text, photos, voice, button tap;
   - sends a `CoachReply`: text, image, buttons, link, view;
   - says what its app can do (`Capabilities`);
   - checks webhook authenticity.

   Adding WhatsApp or iMessage means adding a connector folder and nothing else.
2. **Reuse the MCP server as it is.** The coach doesn't call tool code directly. It connects an MCP client in-process to `createServer(...)`, the way `tests/support/mcp.ts` `connectAs` already does. Tool rules, roles (`withRoles`), allergy checks and the setup guide all come along unchanged.
3. **Text-first, never-a-dead-end replies.** When an app can't show a view, the coach summarises it in text and adds a link if one is available.

**Why Messages API and not Managed Agents:**
- The tools must run inside the Worker with the person's own D1 access.
- No sandbox is needed.
- Managed Agents would add per-session runtime billing and a token per person for a remote MCP server.

---

## Decisions to make before starting

| # | Decision | Default in this plan |
|---|---|---|
| 1 | Serve the views as web pages again (Telegram Mini App, iMessage links)? This walks back part of "web app retired 2026-10-16". | Yes, but only the existing view bundles, behind short-lived signed links. No logins and no new pages. |
| 2 | Coach model | **Two models, routed (T10):** `COACH_MODEL_FAST` (default `claude-haiku-5-5`) for everyday text and `COACH_MODEL_SMART` (default `claude-sonnet-5-5`) for photos, plans, injuries and "why" questions; some things need no model at all. Opus only if evals show a clear gap. Cost per active user about $2 to $5 a month, against about $15 to $18 on Sonnet only and about $1 on Haiku only (assumptions in T10). **Until T10 ships** there is one `COACH_MODEL`: it is `claude-opus-5-5` in `wrangler.jsonc` today, so set it to `claude-sonnet-5-5` for a beta before T10. Decide the split from a week of beta cost data. |
| 3 | Per-person daily limit | 60 messages and $1 of model spend a day. When reached, a friendly "back tomorrow" reply that costs nothing. |
| 4 | `delete_my_account` in chat | Left out. The coach points to Claude or the support email. |
| 5 | Nudges by text or by email | Each person picks. Chat replaces email once linked, unless they ask for both. |
| 6 | Privacy notice | Add the new processors: Anthropic (model), Telegram, and later Meta and the iMessage gateway. Model calls leave the EU even though D1 and the Durable Objects stay in it. Must ship before the beta. |
| 7 | Own API key (T9) | First Anthropic keys (T9a), then OpenRouter (T9b), and direct OpenAI and Gemini keys only if people ask (T9c). People choose from a list of models that passed the evals, never a free-typed model name. With a key there's no daily limit. When their key fails, the coach says so; it doesn't quietly switch to our key beyond the normal free allowance. |

---

## Phase 1: Telegram

Each PR passes `npm run check -w @fitwell/mcp`. New logic gets vitest tests with a fake Telegram API and a fake Anthropic client: recorded responses, no network.

### PR T1. The shared coach (`src/coach/`)

**What's added:**
- Dependency `@anthropic-ai/sdk`. Secret `ANTHROPIC_API_KEY`. Var `COACH_MODEL` (replaced by `COACH_MODEL_FAST` and `COACH_MODEL_SMART` in T10).

**`src/coach/tools.ts`:**
- `coachToolsFor(env, user)` builds `createServer(...)` for the person and connects an MCP `Client` in-process, like `connectAs`.
- Runs `listTools` once per turn and keeps tools whose `_meta.ui.visibility` isn't `['app']`. Those view-internal tools exist only for widgets.
- Also leaves out the admin and invitation tools and the ones in decision 4.
- Turns each tool into an Anthropic tool definition (`name`, `description`, `input_schema`). The order is fixed so the cache prefix stays stable.
- `run(name, args)` returns the tool result's text (the JSON plus the role instructions `withRoles` adds) and whether it was an error.

**`src/coach/prompt.ts`:**
- The system prompt is `FULL_GUIDE` (`src/instructions/guide.md`; it was `SERVER_INSTRUCTIONS` until that became the short text for MCP clients) plus a new `src/instructions/chat.md`. That file covers:
  - short messages, no tables, at most one question at a time;
  - no widgets: summarise a view's JSON in two or three lines and offer the view if the app can open it;
  - stay on fitness, food and training, and politely turn down anything else (WhatsApp policy needs this, see Phase 2);
  - the person's local date and time, and the app's capabilities.
- The changing parts (time, app, capabilities) go in a mid-conversation system message after the cache breakpoint, never in the cached prefix.

**`src/coach/loop.ts`:**
- `runTurn(history, newMessages, tools)` runs a manual tool loop with:
  - `cache_control` on the tools and system prompt;
  - `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`), so a refusal is retried on a fallback model;
  - at most 8 tool rounds, then a short "let me stop here" reply;
  - parallel tool calls run together, with all results returned in one message;
  - the whole `response.content` appended to history, not only the text.
- `stop_reason` handling:
  - `refusal` sends a plain apology.
  - `max_tokens` sends what we have.

**Confirmations:**
- A tool with `destructiveHint: true` never runs straight away. The loop returns it as `{ type: 'confirm', tool, args, summary }` and the connector shows Yes/No buttons.
- Yes runs it in the next turn; No tells the coach it was cancelled.
- This replaces Claude's own "ask before destructive" behaviour, which we no longer get for free.

**Usage logging:** each turn writes model, input, cached-input and output tokens, and the computed cost to `coach_usage` (see T2).

*Done when:* a test runs "had 200 g of chicken and rice for lunch". The fake model calls `search_foods`, then `log_food`, then replies; the food log has the entry; and the turn's cost is recorded.

### PR T2. Storage and the conversation object

**Migration `0037_channels.sql`:**
- `channel_identities`
  - Columns: `user_id`, `channel` (`telegram | whatsapp | imessage`), `external_id`, `display_name`, `linked_at`, `last_inbound_at`, `notify` (0/1), `status`.
  - Unique on `(channel, external_id)`.
  - Deleted with the user.
- `link_tokens`: `token_hash`, `user_id`, `channel`, `created_at`, `expires_at` (15 min), `used_at`. One-time use; only the hash is stored, as in `login_requests`.
- `channel_inbox`: `(channel, update_id)` primary key plus `received_at`. Skips messages the app retries; rows are pruned after 7 days.
- `coach_usage`: `user_id`, `day`, `messages`, `input_tokens`, `cached_tokens`, `output_tokens`, `cost_micros`. One row per person per day; drives decision 3.

**`src/coach/conversation.ts`: the `Conversation` Durable Object (SQLite storage):**
- Wrangler binding created with `jurisdiction: 'eu'` (`env.CONVERSATIONS.jurisdiction('eu')`), so chat history stays in the EU like D1.
- Named by `user_id`, so all of a person's apps share one conversation and history.
- `enqueue(message)` stores the message and sets an alarm 1.5 s ahead, so three quick texts become one turn.
- The alarm runs `runTurn` and sends the reply through the right connector.
- One turn at a time.
- History: the last 40 messages, and a conversation silent for 48 hours starts fresh. Photos are replaced by a note and tool results are cut to 6,000 characters once the turn is over. Longer memory is Fitwell's own data, which the tools already read.
- Typing indicator: refreshed every ~4 s while a turn runs.

**Account deletion:** `deleteUser` also deletes the person's `channel_identities` and clears their Durable Object.

*Done when:* three messages sent 200 ms apart produce one model call, and a retried message produces none.

### PR T3. Telegram connector (`src/channels/telegram/`)

**Setup (`scripts/telegram-setup.ts`):**
- BotFather creates the bot. The token is secret `TELEGRAM_BOT_TOKEN`, plus a random `TELEGRAM_WEBHOOK_SECRET`.
- The script calls `setWebhook` (with `secret_token` and `allowed_updates: [message, callback_query]`), `setMyCommands` (`/start`, `/today`, `/stop`, `/help`), `setMyDescription` and `setMyShortDescription`.

**Webhook route `POST /channels/telegram`** in `src/index.ts`, before the OAuth provider:
- Rejects a request without the matching `X-Telegram-Bot-Api-Secret-Token`.
- Skips repeats by `update_id`.
- Answers 200 at once. The work happens in the Durable Object.

**Who is messaging:**
- A known `from.id` goes to their conversation.
- An unknown one gets a fixed reply with no model call: what Fitwell is, how to connect, and the request-access link.

**Sending:**
- `parse_mode: HTML`, with escaping in `render.ts`.
- Text over 4,096 characters is split at paragraph breaks.
- Buttons are an `inline_keyboard`. A tap (`callback_query`) is answered with `answerCallbackQuery` and becomes a `ChannelMessage` of type `button`.

**Capabilities:** buttons yes, Mini App yes (after T7), texting first always allowed, no markdown tables.

*Done when:* in a test, an update with a bad secret gets 401, an unknown sender gets the fixed reply, and a linked sender's text reaches the conversation.

### PR T4. Linking accounts

**Starting from Claude** (most current users):
- New MCP tool `connect_chat_app` (`src/tools/chat.ts`) with a `channel` argument (only `telegram` for now). It returns `https://t.me/<bot>?start=<token>`, one-time and valid 15 minutes, and says whether a chat is already connected. The bot's @name is the secret `TELEGRAM_BOT_USERNAME`.
- Telegram then sends `/start <token>`. The bot does not link yet: it shows which account the link belongs to (the email, masked) and asks Yes or No, and only Yes uses the code. Without this, anyone could send someone their own link and take over the chat of whoever pressed Start. It also says when the chat is connected to another account now and Yes would move it. The coach then says hello and, for a new account, starts the setup from `get_profile`.
- The tool is left out of the coach's own tool list, and listed as unlisted on the landing Tools page until the beta opens (T8).

**Starting from Telegram** (changed from the first draft, which had a web page):
- Everything happens in the chat, with no page, cookie or polling:
  1. `/start` asks "Which email do you use for Fitwell?"
  2. The person sends the address. If it is a Fitwell account that has signed in before (so it accepted the terms), a 6-digit code is emailed. The answer is the same for every address, so the chat can't be used to find out who has an account.
  3. The person types the code and the chat is linked.
- Same limits as the web sign-in: 5 tries per code, 10 minutes, at most 3 codes per address and 5 per chat each hour. Codes are stored hashed and work once.
- Migration `0038_link_attempts.sql`: `link_attempts` (one open attempt per chat account) and `link_sends` (for the hourly limits).

**Someone who never signed in through Claude** (a friend who does not use it): they can be invited like anyone, and are sent the code. After the code, the chat shows the terms and the privacy notice and connects them when they reply AGREE, which records the same consent a first sign-in does (migration `0040_link_consent.sql`: the attempt gets a third step). Without this, only people who already use Claude could ever connect, which defeats the point. An invitation unused for 30 days behaves as never invited.

**In the chat:**
- `/stop` pauses nudges for that chat, `/resume` turns them back on.
- `/unlink` asks for confirmation with buttons. Disconnecting removes the link, and the conversation too when no other app is linked.
- `/cancel` ends a linking attempt.
- When a person links a different Telegram account, the old chat is told.

**One account each way:** one Telegram account links to one Fitwell user and vice versa. Linking again moves the link.

*Done when:* both paths are tested end to end with fake Telegram calls, and an expired or reused token and a wrong or reused code are refused. (Done: `tests/telegram.test.ts`.)

### PR T5. Photos, voice and barcodes

- **By reference, not by value:** the webhook puts only a reference (`MediaRef`: app file id, kind, length) in the person's inbox, because a Durable Object value is limited to 2 MB. The file is fetched when the turn runs, with "typing…" showing.
- **Photos** come in through `getFile`, are downloaded on the Worker and sent to Claude as base64 image blocks (the largest size Telegram makes, at most 1280 px). Meal photos follow the server instructions as written: name each item, `search_foods`, estimate grams, log with `amount_estimated`. The photo is replaced by a "[photo]" note in the stored history once the turn is over.
- **Barcodes:** the prompt asks the coach to read the digits off a barcode photo and call `lookup_barcode`, and to ask for them typed when they are unreadable.
- **Voice notes** are transcribed with Workers AI's `@cf/openai/whisper-large-v3-turbo` (an `AI` binding; the audio stays on Cloudflare), behind a small `Transcriber` interface so the model can be swapped. The transcript goes to the coach as text marked "[Voice note, transcribed by machine and possibly inexact]".
  - **Open risk:** Cloudflare does not list OGG/Opus, Telegram's voice format, among the formats this model accepts. Test a real voice note after deploying. If it fails, the person is asked to type and the error is logged; the fix is a different model behind the same interface.
- **Limits:** photos up to 5 MB and voice up to 2 minutes (and 10 MB of audio). Anything larger gets a fixed reply and no model call.
- **A file that cannot be used:** if it was the only thing sent, the person gets the reason and no model call; if there are other words, the coach sees a note about the failed attachment and answers the rest.

*Done when:* a test with a recorded photo update produces an image block in the model request, and a voice note reaches the model as a transcript. (Done with fakes: `tests/telegram-media.test.ts`, `tests/conversation.test.ts`. Real Whisper and real Telegram files are still to try.)

---

### PR T6. The coach texts first

**Delivery in `runDigests` (`src/digests/chat.ts`, `chatText.ts`):**
- When a person has a connected chat that can be texted now (linked, not paused with `/stop`, and allowed by the app: WhatsApp only within 24 hours of their last message), the weekly summary, the 3-day nudge, the assigned-workout reminder and the coach summary go there instead of email (decision 5). `digest_log` still prevents duplicates.
- **Their choice:** `chat_reminders.deliver_via` in `update_profile` is `auto` (chat when connected, else email: the default), `email`, or `both`.
- **Fallback:** if the chat cannot be reached (the app is down), `auto` sends the email instead, so a reminder is not lost. A blocked bot counts as sent.
- Every chat reminder ends with how to pause it (`/stop` on Telegram).

**Message content:** version 1 has no model call, so it is free and predictable. The chat texts share their facts with the emails (the weekly facts and the trainee lines are one function each) and are spoken to the coach in the chat ("tell me what you ate") instead of to Claude. Version 2 (later) lets the coach write the nudge from `get_progress`, capped at one model call per person per day.

**New morning check-in (opt-in, chat only):** goals, planned meals and the training waiting (an assigned workout first, else the saved workout that has waited longest), from the same data as the Today view, in the local morning (07:00 to 10:59). Nothing is sent or recorded for someone without a chat, so connecting later still gets it. Off until asked for (`chat_reminders.morning_checkin`); the coach is told it may offer it, once, after a few uses.

**Migration `0039_chat_digests.sql`:** `profiles.digest_morning`, `profiles.digest_via`, and `digest_log` accepts the `morning` kind.

*Done when:* the existing digest tests pass unchanged, and new tests cover chat delivery, `/stop`, the fallback, quiet hours and the morning check-in. (Done: `tests/digests-chat.test.ts`.)

### PR T7. Views in a Telegram Mini App

**The page `GET /app/view?v=<view>`** (`ui/miniapp`, built with the other views into `src/ui/generated/miniapp.ts`): Claude's way of showing a view, for Telegram. It is `dev-host/host.ts` made real: it connects to the person's data, fetches the view's page, and gives the view its data and its tool calls through the same `AppBridge` Claude uses. The view is a sandboxed frame; the page's content policy lets it reach only its own origin.

**Who is using it: what Telegram signs, not a link.** Telegram opens a Mini App with `initData`, signed with the bot token. The page sends it as `Authorization: tma <initData>` and the server (`src/app/telegramAuth.ts`):
- recomputes the hash (secret = HMAC-SHA256("WebAppData", token)) and compares in constant time;
- refuses data older than a day or from the future, bots, and anything without a plain numeric user id;
- finds the Fitwell person that Telegram account is connected to (T4). A Telegram account that is not connected gets 403. (This replaces the first draft's signed links, which are still the plan for WhatsApp and iMessage.)

**`POST /app/mcp`: the person's data for the page, with almost no reach.** It serves the ordinary server for that person with `onlyTools`: only the tools in `src/app/views.ts` are registered (what opens each view and the tools its own buttons call: 17 in all), so any other tool does not exist there, whatever the page, or someone holding a valid initData, asks for. Nothing that sends, shares, deletes, exports or changes the profile is reachable. The view table is one file imported by both the server and the page, so they cannot disagree.

**Views:** today, dashboard, review (weekly), meal_plan, muscles and lift (an exercise by name). "Read-only" in the first draft meant no new powers: the Today and meal-plan views keep their own buttons (log a planned meal, add water), which are the same calls as in Claude. The food view is the result of logging, so there is nothing to open.

**`open_view` (coach tool, only where the app can open a view):** the coach calls it after saying the two or three things that matter. It makes the reply carry buttons, up to three, one per row, each a `web_app` button that opens the page on that view. The prompt tells the coach to say the button is there and not to describe what is inside.

**Theme:** the page follows Telegram's light or dark scheme, and tells the view when it changes. Links a view opens go through Telegram.

*Done when:* the dashboard and Today open from a button in Telegram on iOS and Android and show the same data as in Claude, and a forged initData is refused. (Done: a real Chromium opens the real Today view against the Worker with a faked `window.Telegram`, shows the right person's data, follows the theme and refuses forged data: `tests/miniapp-browser.test.ts`. Still to try: a real phone.)

---

### PR T8. Guardrails and the friends beta

**Limits (decision 3), `src/coach/limits.ts`:**
- 60 messages and $1 a day for each person, counted from `coach_usage`, checked before anything is sent to the model, a photo is fetched or a voice note is transcribed, so the refusal costs nothing. `COACH_DAILY_MESSAGES` and `COACH_DAILY_USD` override them. A value that is not a positive number is ignored, never read as "no limit".
- Counted by the **UTC date**, not the person's local day, so changing time zone gives no fresh allowance.
- Every message of a burst counts, though it is answered as one turn; at most 6 photos or voice notes are read in one turn; at most 50 messages can wait for a turn.
- What the model was paid is recorded even when the turn then fails (a failure is not a free retry), and a model missing from the price table counts as the dearest known one, so the cost limit cannot be made unreachable.
- Someone on their own key (T9) will not be limited: it is their money.
- **For the owner:** one log line a day (06:00 UTC), `coach_cost`: people, messages, cost and the most one person used, to tune the limits from.

**Forgetting:** the conversation is erased 2 days after the last message (an alarm in the Durable Object), at once on `/unlink` or when the account is deleted. This is what the privacy notice promises, and a test keeps the two in step.

**Privacy notice and terms (decision 6), `src/auth/pages.ts`:** new paragraphs, in the existing style, for what is kept, where a chat goes (Anthropic, outside the EU, with the health data the coach reads; Telegram, not end-to-end encrypted; Cloudflare Workers AI for voice), how long, and the consent given by connecting. The terms say the chat coach is an AI that can be wrong and has a daily limit. `/privacy` in the bot gives the notice to anyone, connected or not. **This is legal text in the owner's name: read it before deploying.**

**Bot profile:** `npm run telegram:setup` sets the name, description and commands. The picture is set in BotFather (`/setuserpic`); its privacy policy is the `/privacy` command.

**Evals (`tests/coach-evals/`), run by hand, never in CI:** 36 scripted conversations against the real model, checked by plain rules on what the coach did (which tools ran, whether it asked first) more than on its wording: logging from text, voice and photo, a restaurant estimate, allergies, targets, workouts, changes that need a yes, off-topic questions, medical and crash-diet safety, instructions hidden in data, views, brevity. `npm run coach:eval -w @fitwell/mcp` is a dry run (arranges every scenario, calls no model, costs nothing); `-- --run` spends real money (the report says how much) and writes `results/<model>-<date>.md`. Two photo scenarios are skipped until a photo is put in `tests/coach-evals/fixtures/` (`meal.jpg`, `barcode.jpg`). The harness itself is tested in CI with a fake model, and so is every scenario's setup against the real tools.

**Landing site: not done.** A "Talk to the coach in Telegram" button needs the bot's name, which does not exist yet, and `apps/landing/site` is synced from Lovable. When the bot exists: add the button (`https://t.me/<bot>`) and move `connect_chat_app` from `UNLISTED_TOOLS` to the Tools page.

**Beta runbook:**
1. Create the bot with @BotFather; set its picture.
2. Secrets (`wrangler secret put`): `ANTHROPIC_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` (24 or more characters of `A-Za-z0-9_-`), `TELEGRAM_BOT_USERNAME` (without the `@`).
3. Apply the migrations `0037` to `0041` (`0036`, the removal of the waiting list, comes from main) to the remote database; the Durable Object migration runs on deploy.
4. Deploy, then `npm run telegram:setup -w @fitwell/mcp`.
5. Run the evals on both tiers (`-- --run`; the fast tier on Haiku, the smart tier on Sonnet), read the failures, and commit the reports. If a fast-tier scenario fails, fix the prompt or route that kind of message to the smart model before the beta, or set `COACH_MODEL_FAST` to an empty string to run everything on the smart model.
6. Read the privacy notice and the terms.
7. Invite 5 to 10 friends in the usual way. They connect with `/start` in the bot (they accept the terms there), or with `connect_chat_app` from Claude.
8. Try by hand what tests cannot: a real voice note (Whisper may not accept Telegram's OGG/Opus), the Mini App buttons on iOS and Android, a photo of a meal and of a barcode.
9. Watch for two weeks: the `coach_cost` line, and `SELECT day, COUNT(*), SUM(messages), SUM(cost_micros)/1e6 AS usd FROM coach_usage GROUP BY day` for the spread.
10. Afterwards decide the model (decision 2) and the limits from the real numbers.

*Done when:* the beta has run a week, cost per active user is known, and no conversation has broken a guardrail.

### PR T10. Model routing and cost cuts

**Goal:** bring the cost per active user from about $15 a month (Sonnet only) to about $2 to $5, by using a different model for different work, without changing what the coach can do.

**Where the cost comes from.** Reading the numbers before changing anything: the coach sends its whole tool list and instructions with every turn, about 33,000 tokens today (94 tools, about 28,000, plus about 5,000 of instructions; measured as 101,000 and 19,000 characters). That part is cached, but a cache lasts only 5 minutes, and a person logging meals hours apart almost always finds it cold. So most messages pay to write the whole thing again (1.25 times the input price), and the answer itself is a small part of the bill. For a person who logs 4 to 5 meals a day, goes to the gym 3 times a week and asks one other question a day (about 240 messages a month, assuming about 60% find a cold cache):

| | Cold turn | Warm turn | Per month |
|---|---|---|---|
| Sonnet 5.5, all 33,000 tokens | about $0.095 | about $0.01 | about $15 |
| Haiku 5.5, all 33,000 tokens | about $0.005 | about $0.001 | about $1 |
| Haiku 5.5, the 26-tool set (about 14,000 tokens, measured: 33,000 characters of tools plus the same 19,000 of instructions) | about $0.002 | under $0.001 | under $0.50 |

These figures are my arithmetic from the price list (Sonnet $2 per million input tokens, Haiku $0.10, a cache write 1.25 times, a cache read 0.1 times), and they agree with the reference numbers below. **They are estimates until the beta shows the real split of cached and uncached tokens in `coach_usage`.** Two things follow: choosing the model matters, and so does making the part that is sent smaller. The smaller tool set helps on both tiers, so it is not an optional extra.

**Targets** (the same person, per month):

| | Cost |
|---|---|
| Haiku only | about $1 |
| Sonnet only | about $15 to $18 |
| **Routed** | **about $2 to $5**: about $2 without photo logging, about $5 if a third of the meals are photos |

Photos are most of the difference: a photo goes to Sonnet, and with its fuller tool set a cold turn is about $0.10.

**1. Routing: `chooseTier(turn)` in `src/coach/router.ts`, used by `src/coach/runtime.ts`**

A small pure function, tested with a table of messages. It sees the message (its words, and whether a photo is attached) and a small piece of state kept with the conversation, and returns `none`, `fast` or `smart`, with a reason that is logged so the rules can be tuned from real traffic.

- **No model (`none`):** handled as plain code in the webhook, next to the existing commands. Proposed:
  - `/today`: today's goals, plan, what is eaten and what is waiting for training, from the same data as the Today view (it is a model question today);
  - `/streak`, `/week` (the weekly facts the Sunday summary already builds), `/dashboard` and `/mealplan` (a Mini App button, no text);
  - `/water 250`, and "water" or "250 ml" alone, through `today_add_water`;
  - "same as yesterday" and "same breakfast as yesterday": only the exact phrases, with an optional meal name, through `log_food` with `copy_from`. Anything less clear goes to a model;
  - nudges, reminders and the morning check-in already use no model (T6).
  The webhook runs these tools through the same in-process toolbox the coach uses, so they follow the same rules (a change that asks first still asks, with the same Yes and No buttons).
- **Fast model (`COACH_MODEL_FAST`, Haiku 5.5):** everyday text: logging food, calories and protein left, streaks, progress, weigh-ins, a logged run or workout, simple questions. It gets the trimmed tool set (section 3).
- **Smart model (`COACH_MODEL_SMART`, Sonnet 5.5):** a photo is attached; a plan or a program is being built or changed; an injury, or a "why" or "how come" question; anything about friends, coaching, challenges or households. It gets the full tool set.
- **Stays smart for the next turn** when the last turn used a planning tool or an image, so "make day 2 lighter" does not drop to Haiku in the middle of a plan. The planning tools are named in one list (`save_meal_plan`, `save_workout_template`, `create_program`, `assign_program`, `assign_workout`, `start_workout`, `suggest_meals`, `suggest_progression`, `get_planning_context`, `search_exercises`, `add_injury`, `end_injury`, `save_recipe`, `import_recipe`).
- **Safety net:** a fast turn that ends in an error, or in two failed tool calls in a row, makes the next turn smart. A refusal on the fast model is retried at once on the smart one in the same turn (Haiku 5.5 has no server-side refusal fallback, so the smart tier is its fallback).
- **A way out for the fast model (an addition to your list):** the fast tier gets one extra synthetic tool, `hand_over`, which re-runs the same turn on the smart tier with the full tool set. Without it, a message the rules sent to Haiku that turns out to need a tool outside its set can only fail. The prompt says to use it for anything outside its tools. Every hand-over is logged: a frequent reason is a rule to add.
- **Rules added while building** (each found by a test, not by guessing): a meal out ("restaurant", "takeaway") goes to the smart model, since a restaurant estimate with a range is one of the things it must handle; so does anything sent or shared to a person or an email address, because the fast tier has no tool for that; and "give me a workout", "what should I eat" and "ideas for dinner" count as asking for a plan. A table test pins the tier of about 50 example messages.
- **How a hand-over works:** the fast model's message is not run (nothing it asked for in that message is done, so nothing is done twice). The smart model carries on from the same conversation, including anything the fast model had already done in earlier steps of the turn, with every tool. A refusal by the fast model is handed over in the same way. The message is counted once, on the model that answered; each model is paid for what it did.
- **Opus is not used** unless evals show a clear gap. `COACH_MODEL_SMART` can be pointed at it with no code change.

The state that routing needs (`stayOnSmart`, `failedFast`) is two optional fields on the conversation state (T2), absent for conversations that already exist.

**2. Settings:** `COACH_MODEL_FAST` (default `claude-haiku-5-5`) and `COACH_MODEL_SMART` (default `claude-sonnet-5-5`) replace `COACH_MODEL` in `wrangler.jsonc`, and the types are regenerated. **The way back:** set `COACH_MODEL_FAST` to an empty string: routing is off and every message runs on the smart model with every tool. A deployment that has only the old `COACH_MODEL` keeps working as one model for everything (routing off), and a `COACH_MODEL_FAST` next to it turns routing on with the old model as the smart one.

**3. Tool sets (`src/coach/tools.ts`, next to `CHAT_EXCLUDED`):** an allow-list `FAST_TOOLS` of about 25 tools for the fast tier, plus `open_view` and `hand_over`. Proposed:
- profile and goals: `get_profile`, `update_profile`, `set_goals`, `suggest_targets`;
- food: `search_foods`, `log_food`, `get_food_log`, `edit_food_entry`, `delete_item`, `lookup_barcode`, `save_custom_food`, `get_recipes`, `log_planned_meal`, `get_meal_plan`;
- body and training logs: `log_body`, `log_cardio`, `log_past_workout`, `log_session`, `get_workout_history`, `list_workout_templates`;
- progress: `get_progress`, `get_streaks`, `set_streak_freeze`, `show_today`.
The list is checked against the real tools, and the pinned list of tools that ask first (`tests/coach-loop.test.ts`) is checked for both tiers: every tool in `FAST_TOOLS` that needs a yes is still marked, so a confirmation cannot be lost by moving to the cheaper tier. The tool lists are sorted and fixed per tier, so each tier has its own stable cache prefix (two caches instead of one; the numbers above already assume this).

A shorter instruction text for the fast tier is possible later, and worth more than the first estimate: measured, the instructions are 19,000 characters against 33,000 for the fast tier's tools, so they are over a third of what the fast model reads. Cutting them to a quarter would take the fast prompt from about 14,000 to about 10,000 tokens. It is not part of this PR: measure the beta first.

**4. Memory:** the stored history stays at 40 messages (it is shared between tiers, and has no model-specific parts: the provider keeps only text and tool calls, so a conversation can change model at any turn). The fast tier is sent only the last 15, cut so that it never starts on a tool result whose call was dropped; the smart tier is sent all 40. Done only if the fast-tier evals still pass with it.

**5. Usage by model:** migration `0041_coach_usage_model.sql` adds a `model` column to `coach_usage`. The primary key becomes `(user_id, day, model)`, so the table is rebuilt (rows already there get an empty model), and each model has its own row per person per day. The T8 daily limit does not change: `usageOn` sums all of a person's rows for the day, so 60 messages and $1 hold across both models, and a failed turn is still recorded under the model that was paid. `costReport` gets a per-model breakdown (cost, messages, and cached against uncached tokens), which is what the beta needs to confirm the estimates above. The own-keys migration (T9) becomes `0041`.

**6. Evals (`tests/coach-evals/`):** each scenario gets a `tier` (`fast`, `smart` or `both`), and the runner takes `--tier=fast|smart`, which uses that tier's model and tool set exactly as routing would, with one report per tier (`results/<tier>-<model>-<date>.md`). `--fast-model` and `--smart-model` choose the models. A scenario tagged for one tier is checked against the router, so what must pass on Haiku is what is sent to Haiku. New scenarios cover the cases where the routing could be wrong or a tier might lack something: a workout plan with equipment limits, a plan with an injury, a plan changed on the next turn (stays smart), a message that needs a tool the fast set lacks (`hand_over`), and "same as yesterday" typed loosely (falls to a model). A table-driven test also pins which tier each of about 40 example messages gets.
- **Haiku must pass:** logging from text, calories left, streaks, the allergy warning, the off-topic refusal, and asking before changes (the confirmation scenarios), plus the injection scenarios.
- **Sonnet must pass:** a photo of a meal and of a barcode, a restaurant estimate with a range, and workout plans with constraints (equipment, injury).
- A scenario a tier fails is either fixed in the prompt or moved to the other tier by a routing rule, never ignored. A model gets a report in `results/` only after a clean run.

**7. The plan:** decision 2 is updated to two models (below), and the cost lines elsewhere in this plan point here.

**Risks and open questions:**
- **Haiku and safety.** The allergy warning comes from the tool's own result (`log_food` reports the match), so the fast model only has to pass it on. That is what the eval checks, and it is the one fast-tier failure that would be a safety problem, not a quality one. If Haiku fails it even once, the rule is that any message that mentions a food goes to a model that passes, not that the check is dropped.
- **Wrong routing costs either way:** too much on Haiku gives worse answers, too much on Sonnet gives the old bill. The reason logged for every routing decision, and the per-model rows, are how the rules are tuned during the beta. The first version should lean towards Sonnet when unsure.
- **Cold caches are the real cost** (see above). If the beta shows most turns are cold even on the fast tier, the next steps are the shorter fast-tier instructions and, where a person writes several times an hour, a one-hour cache (it costs twice the input price to write, so it only pays when it is hit at least twice).
- **Two caches** means each tier warms separately, so a person who alternates between tiers pays a cold start on each.
- **Haiku 5.5 limits** to check in the first eval run: it has no server-side refusal fallback (handled above), and its price applies to prompts up to 100,000 tokens (far above what we send).

*Done when:* the routing table test passes; the fast-tier evals pass on Haiku and the smart-tier evals pass on Sonnet; the per-model rows show in `coach_usage`; and the beta's `coach_cost` line shows a cost per active user in the targeted range, or says why not.

*Status:* built and tested with a fake model (the routing table, a conversation through each tier, the hand-over, the tool sets and their confirmations, the plain commands, usage by model, and the eval harness for both tiers). **Not yet done: the paid eval run on Haiku and on Sonnet, and the beta numbers.** Until the evals have passed on Haiku, routing should be treated as unproven: if a fast-tier scenario fails, fix the prompt or move that kind of message to the smart tier by a routing rule.

**As built, beyond the plan above:** the plain commands are `/today`, `/streak`, `/week`, `/dashboard`, `/mealplan`, `/water [ml]`, and the exact phrases "same as yesterday" / "same lunch as yesterday" / "repeat yesterday" (anything extra, such as "but add a coffee", goes to a model), `water`, and "250 ml". "Same as yesterday" runs through the same `log_food` tool the coach uses, so the allergy check and every other rule apply. Migration `0041_coach_usage_model.sql`. The fast tier is sent the last 15 messages but the conversation still keeps 40.

---

### PR T11. Full screen for the views, in Claude's apps

The views also appear inline in a Claude chat, in a frame that is only so tall. This is about giving them the whole screen there (on the phone, mainly). It is separate from the chat apps above, but it is the same views.

**Step 1, built:** a "Full screen" button (`ui/shared/fullscreen.ts`), the MCP Apps way of asking the host for the whole screen (`ui/request-display-mode`). It is in eleven views: dashboard, weekly review, Today, meal plan, lift progress, exercise and muscle map, shopping list, food log, coaching, crew and the workout player (not the short milestone card). The ten plain pages get a labelled button on a row at the top; the player, which has its own tuned layout, gets an icon in its title bar beside the clock instead.
- A host offers a mode only if the view says it supports it, so each view now declares `availableDisplayModes: ['inline', 'fullscreen']`.
- The button is on the page but hidden until the host's context lists `fullscreen`. **On a host that does not, nothing shows and nothing moves.** That is also the test: if Claude's phone app offers full screen, the button appears there.
- It follows the host's answer, not the request (a host that stays inline leaves the button as it was), and follows the host's own changes (its own button, a swipe down). It listens with `addEventListener`, so each view's own theme handling is untouched.
- The Telegram Mini App does not offer it (the page is already full height there).
- Tested in a real Chromium for all ten views: hidden without host support, visible with it, the request and the answer, a refusing host, a host that changes the mode itself, and the theme still following the host.

**The workout player in full screen.** Inline the player grows with its card and Claude's chat scrolls it (a card never scrolls by itself there, because the chat takes every vertical swipe). Full screen has a frame of its own, so there the layout changes (`html.fullscreen`): the header (title, strip, arrows) stays at the top, the cards take the rest of the screen and each scrolls by itself, the dock (Log set, Skip) sticks to the bottom of the screen, and a short card fills the screen with its dock at the bottom. The cards still swipe sideways. The first design, a page that scrolls as a whole with a sticky header and dock, does not work here (the body hides horizontal overflow and the cards sit in a sideways scroller, so nothing can stick to the screen), and a browser test found it. Tested in a real Chromium: hidden without host support, the icon beside the clock, the request and the answer, the card scrolling and the page not, the header and dock staying put, a short card filling the screen, the swipe, logging a set from the dock, going back inline, and the frame changing size.

**To try:** ask Claude on the phone for the dashboard. If a "Full screen" button shows above it, press it. If not, Claude's phone app does not offer the mode (yet), and the next step is the only way to get more room.

**Step 2, not built: "Open in the phone's browser".** A view asks the host to open a link (`openLink`) and the browser shows the same view on a whole page. It needs a one-time link (about 15 minutes, used once) that starts a short session for that person's own data, reaching only the same 17 view tools as the Mini App. The link is a bearer token: anyone who gets it in that window sees that view. About 1 to 2 days with the security care that needs, and it partly reverses "web app retired", for the person's own views only (decision 1 allowed signed links). Build it only if step 1 finds no full screen on the phone, and for the views worth it (dashboard and weekly review first).

---

### PR T12. No AI in the chat apps, by default

**The decision (after T1 to T11 were built):** the chat coach is switched off. The people the bot was meant for do not use Claude, ChatGPT or Telegram, the AI chat costs money per message and brings API keys, billing, tax, health data sent to an AI provider outside the EU and a safety burden, and nobody has said they would use or pay for it. The bot stays, as a companion for people who already use Fitwell through Claude or ChatGPT.

**What the bot does with no AI** (`COACH_AI` is `off` in `wrangler.jsonc`, and anything other than exactly `on` is off):
- **Sends** the reminders and summaries a person asks for: the weekly summary, the nudge after quiet days, the morning check-in, assigned-workout reminders, the coach summary. All of them are filled in by code from the person's data (T6), so there is no model and no cost.
- **Shows** their own data: `/today`, `/week`, `/streak`, `/water`, "same as yesterday", and Mini App buttons for the dashboard, the weekly review, the meal plan, the muscle map and lift progress (T7, T10 plain commands).
- **Does not** read free text, photos or voice notes. Any of them gets one fixed reply that says what the bot does and points to Claude or ChatGPT. `/help` and `/start` say it is not an AI.
- **Linking** works as before, including for a friend who never signed in through Claude, but the consent step now says the true thing: there is no AI in the chat and nothing written there goes to one. After linking, the person is told what the bot does instead of a coach saying hello.
- **A backstop:** if a message reaches the conversation anyway, it gets the fixed reply and no model is called.

**What is off, and costs nothing while it is:** the model, `ANTHROPIC_API_KEY` (not needed), the daily limits and the cost line (nothing to count), the evals (nothing to test), routing (T10) and own API keys (T9). The code stays, tested, and `COACH_AI=on` turns it back on (then it needs the key and the two models).

**The privacy notice and the terms follow the switch** (`/privacy` and `/terms` are built per request): with it off they say that nothing written to the bot goes to an AI model or provider, that the bot is not an AI, and that if an AI coach is ever switched on this notice will say so first. With it on, they describe the AI as before. A test checks both, through the real Worker.

**The bot's profile** (`npm run telegram:setup`, with `COACH_AI` left unset) describes a companion, not a coach.

**Still to decide, and not built:** a `/workout` command that lists the saved workouts as buttons and opens the player in the Mini App. It needs the player's tools allowed in the Mini App (more write tools than the views have now) and a check that a saved workout can be started without an AI.

**Beta runbook with no AI:** 1. create the bot; 2. secrets: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME` (no Anthropic key); 3. apply migrations `0037` to `0041` (`0036`, the removal of the waiting list, comes from main) and deploy; 4. `npm run telegram:setup -w @fitwell/mcp`; 5. read the privacy notice and the terms; 6. link yourself and try each command, the buttons and a reminder (run the digests by hand or wait for the hour); 7. only then invite friends who already use Fitwell in Claude or ChatGPT. The cost to watch is Cloudflare's, which is small. Steps about evals, models and cost per user apply only if the AI is switched on.

**The tool list stays as it was until the bot is set up (T13).** `connect_chat_app` and the `chat_reminders` option of `update_profile` (with the chat wording of its descriptions) are registered only when `TELEGRAM_BOT_USERNAME` is set. Until then ChatGPT's listing and Claude's directory see exactly the tools and descriptions they were approved with, so deploying this code needs no resubmission, and `get_profile` / `update_profile` read none of the chat columns of `profiles`. The coach in a chat (`COACH_AI=on`) always has the reminder options. **Order matters when you turn the bot on:** apply migrations `0037` to `0041` first, then set the secrets. Setting the bot name before migration `0039` makes `get_profile` fail, because it reads `digest_morning` and `digest_via`. The hourly digest run reads those columns too, whatever the bot, so apply the migrations as soon as the code is deployed. Turning the bot on changes the tool list, so submit a new version to ChatGPT's and Claude's directories at that time, not before.

---

### PR T9. Bring your own API key (decision 7)

People with their own API key pay for their own model use, and the daily limit doesn't apply to them.

A Claude Pro or Max subscription doesn't include API access. The API is a separate account at console.anthropic.com with prepaid credits. The same is true of ChatGPT and Gemini subscriptions. So this is an option for power users, not the main way to cover costs. People who already pay for Claude can use Fitwell in Claude for free.

T9 comes in three steps that share one design:

| Step | Providers | Connector | When |
|---|---|---|---|
| **T9a** | Anthropic | `src/coach/providers/anthropic.ts`, on the official `@anthropic-ai/sdk` | With Phase 1 |
| **T9b** | OpenRouter (one key, many models) | `src/coach/providers/openaiFormat.ts`, for the Chat Completions request format | After the Telegram beta |
| **T9c** | OpenAI and Google Gemini, with their own keys | The same `openaiFormat.ts` (Gemini through Google's OpenAI-compatible endpoint), only a new key check and evals | Only if people ask |

Most of the work after T9a is evals, not code. Each new model must pass them before people can pick it (see "Tested models only").

**The provider interface (`src/coach/providers/index.ts`), built in T9a:**
- `ModelProvider` has three methods:
  - `send({ system, messages, tools, model, cache })` returns text and tool calls in one internal shape;
  - `classifyError(e)` returns `bad_key | no_credit | rate_limited | overloaded | refused | other`;
  - `checkKey(key, model)` validates a key when it's saved.
- `loop.ts` talks only to this interface. History is stored in one internal format, and each provider converts it to its own messages, tool calls and tool results.
- **Our own key** is also an `anthropic` provider, so the coach loop has one path.
- **Switching provider mid-conversation** (someone changes their key) keeps the text history and drops provider-specific blocks: thinking blocks, cache markers and IDs.

**Tool definitions per provider (`src/coach/providers/schema.ts`):**
- The MCP tools' JSON schemas (from zod) are cleaned up for each provider. Steps:
  - inline `$ref`s;
  - drop keywords the provider rejects (Gemini is the strictest);
  - turn `anyOf` unions with a constant into enums where needed.
- **Test:** for every provider, all chat tools (`coachToolsFor`) convert without error, and the result is under the provider's tool cap (OpenAI allows 128 per request).
- **Test:** the cleaned-up schema still accepts every argument set recorded in the existing tool tests, so nothing valid is lost.

**Tested models only (`src/coach/providers/models.ts`):**
- A fixed list of `{ provider, model, label, tested_at, approx_cost_per_month }`. The settings page shows only these. There is no free-text model field.
- **Getting on the list:** a model must pass the T8 eval suite with no failures in:
  - allergy warnings;
  - calorie ranges for restaurant meals;
  - asking before destructive tools;
  - turning down off-topic questions;
  - meal photos.
- Results are written to `tests/coach-evals/results/<model>.md`.
- **When a provider changes the model:** re-run the evals. A model that fails is hidden from the page; people already using it get a message asking them to pick another.

**Storage (migration `0043_coach_keys.sql`):**
- Table `coach_keys`: `user_id` (primary key, deleted with the user; one active key per person), `provider` (`anthropic | openrouter | openai | gemini`), `ciphertext`, `iv`, `last4`, `model` (must be on the tested list), `created_at`, `last_ok_at`, `last_error`.
- **Encryption:** AES-GCM with WebCrypto, using a new secret `KEY_ENCRYPTION_KEY` (32 random bytes, base64).
- The key is decrypted only inside the turn that uses it. It is never logged, never in history and never in an error message.

**Adding a key (never in a chat message):**
- `/key` in any app, or a new coach tool `manage_api_key`, replies with a link to `/settings/key?t=<signed>`. The link is single-use, expires after 15 minutes and is tied to the person (signed like the T7 links).
- The page is a single form, made with `src/auth/pages.ts` styling:
  - a provider choice (only the providers live so far);
  - a key field;
  - a model choice from the tested list for that provider, with the rough monthly cost next to each;
  - a line saying where their data goes ("Your messages and Fitwell data for each reply are sent to <provider> under your own account");
  - a tip to create a separate key with a spending limit in that provider's console.
- **Check before saving:** `checkKey` makes one cheap call:
  - Anthropic: `GET /v1/models`, or `count_tokens` if that doesn't confirm messages access;
  - OpenRouter: its key-info endpoint;
  - OpenAI and Gemini: their models list.

  A key that fails isn't saved, and the page says why: invalid, no credit, or no access to the chosen model.
- **After saving:** the chat gets "Your own key (…abcd) is on. No daily limit now." Only the last 4 characters are shown anywhere.

**Removing a key:** `/key remove`, the same page, or account deletion. Removing it just switches the person back to the free allowance.

**Pasted-key guard (in every connector, before the Durable Object):**
- Any text that looks like an API key is stopped. It doesn't reach the model, the history or the logs. The patterns cover every provider, including ones we don't support yet, since a pasted key is a leak either way:
  - Anthropic `sk-ant-…`
  - OpenAI `sk-proj-…` and `sk-…`
  - OpenRouter `sk-or-v1-…`
  - Google `AIza…`

  These live in `src/coach/providers/keyPatterns.ts`, with tests that ordinary messages such as "I ate 2 eggs" or a URL are never caught.
- In Telegram, the bot deletes the message.
- In WhatsApp and iMessage, which have no delete, the reply asks the person to delete it.
- The reply always says "Revoke that key in your provider's console, then add a new one here:" with a fresh `/settings/key` link. The reply names the provider when the pattern shows it.

**Using the key (`src/coach/loop.ts`):**
- `runTurn` gets its `ModelProvider`, key and model from `coachModelFor(user)`: the person's key, provider and chosen model if they have one, otherwise ours with `COACH_MODEL`.
- **Caching:** caching works per API account, so own keys can't share the warm cache our traffic keeps up. With a 30K-token tool list, caching decides most of their cost:
  - **Anthropic:** `cache_control` with `ttl: "1h"`, which keeps re-caching to a few writes a day;
  - **OpenAI:** caches long repeated prefixes automatically, so nothing to set, but keep the tools and system prompt first and unchanged;
  - **Gemini:** explicit caching is worth it only for frequent users, so start without it;
  - **OpenRouter:** depends on the model, recorded per model in `models.ts`.

  The settings page's monthly cost figure accounts for this.
- `coach_usage` gets a `key_source` column (`ours | own`) and a `provider` column. Usage on own keys is counted in tokens but never charged against the limit. No cost is computed for other providers' models, and the weekly admin line reports only our own cost.

**When their key fails** (through `classifyError`, the same for every provider):
- `bad_key` (revoked or invalid) and `no_credit`: save `last_error`, reply "Your <provider> key stopped working (…abcd): <reason>. Fix it here: <link>", and don't retry.
- Until it's fixed, the person is back on the free allowance. If that is used up, they get the same "back tomorrow" reply as everyone else.
- `rate_limited` and `overloaded`: one retry after the provider's `retry-after` delay, then "Your API key is rate-limited right now, try again in a minute". We never fall back to our key in the middle of a turn.
- `refused` (a model's safety system declined): a plain apology. Server-side fallbacks apply only to our own Anthropic key.

**Privacy notice and terms:**
- name each provider that can be chosen, and say that with an own key the person's data for each reply goes to that provider under their own account and terms;
- say how keys are stored and that they are used only for that person's coach;
- say that their usage is billed by the provider to them;
- give how to remove a key.

**T9a as built (12 Dec 2026), and where it differs from the text above**
- **Switch:** keys exist only where the server has the secret `KEY_ENCRYPTION_KEY` (`openssl rand -base64 32`). Without it `/key` says so, `/settings/key` is 404 and the privacy notice does not mention keys.
- **The AI is per person now.** `COACH_AI` still decides whether everyone gets the coach on our key (with the daily allowance). A person with a working key of their own has the coach whatever it says, runs on their own account, and is never limited. The privacy notice, terms and linking consent say so when keys are possible.
- **Migration `0043_coach_keys.sql`:** `coach_keys` as planned (AES-GCM, the person's id as additional data, `last4`, `model`, `last_error`), plus `key_tokens` for the one-time links. No `provider`/`key_source` columns on `coach_usage`: usage on a key of their own is recorded under the model name prefixed `own:`, with no cost, so it is not part of the daily allowance (`usageOn`) or of our cost line (`costReport`, which reports it separately as `own`).
- **The page:** `/settings/key?t=` (`src/coach/keyPage.ts`). The link is single use, 15 minutes, and has 5 tries, because each try makes a call to Anthropic. The check is one call of one token to the model they chose (`providers/anthropicKey.ts`), which also shows an empty balance, not only a bad key.
- **Models:** `Automatic` (our routing, Haiku for everyday messages and Sonnet for photos and plans), `Sonnet for everything`, `Haiku for everything` (`providers/models.ts`). **The evals have not been run on them yet.** Run `npm run coach:eval -- --run --tier=fast` and `--tier=smart` before people use it.
- **Chat:** `/key` (the link, or the state of their key), `/key remove`. A key pasted into the chat is deleted and never reaches the coach, the history or the logs, in any message or caption, and the person is told to revoke it (`providers/keyPatterns.ts`: Anthropic, OpenRouter, OpenAI, Google). On a refused key (revoked, no credit) the key is put out of use, they get a fix-it link, and until they save it again they are where they were without a key. Their key's errors are never logged with the provider's wording, and our key is never used in the middle of one of their turns.
- **Not built:** the `manage_api_key` coach tool (the coach never handles keys), OpenRouter and the other providers (T9b, T9c), a retry on their rate limit beyond the SDK's own two.
- **To switch it on:** set `KEY_ENCRYPTION_KEY`, apply migration `0043`, run `npm run telegram:setup -w @fitwell/mcp` with `COACH_KEYS=on` (adds `/key` to the bot's menu). Their cost estimates on the page are mine, from the price list, not measured.

*T9a done when:* tests cover these cases:
- a key is saved encrypted and only `last4` can be read back;
- a pasted key of any provider's shape never reaches the fake model client or the logs, and ordinary messages are never caught;
- a turn with an own key uses that key and the chosen model, and skips the daily limit;
- a revoked key produces the fix-it reply and a fall back to the allowance;
- our own key runs through the same `ModelProvider` path.

*T9b done when:*
- the `openaiFormat` provider passes the same tests against a fake OpenRouter API;
- every chat tool converts within the tool cap;
- at least two non-Claude models have passed the evals and appear on the page.

*T9c done when:* direct OpenAI and Gemini keys pass the key check and fix-it tests, and their models have passed the evals.

---

## Phase 2: WhatsApp

Before starting: Meta business verification and display-name approval can take days to weeks, so start W1 during the Telegram beta.

### PR W1. Meta setup (mostly outside the code)

- A Meta Business account, verified.
- A WhatsApp Business Account with its own phone number, not one already used in the WhatsApp app.
- Display name "Fitwell Coach" approved.
- Cloud API direct, with no business messaging provider in between. Secrets: `WHATSAPP_TOKEN` (system user), `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_ID`, `WHATSAPP_VERIFY_TOKEN`.
- **Policy check:** Meta bans general-purpose AI assistants from the Business API (since 15 Jan 2026), while businesses using AI for their own service remain allowed. Fitwell must come across as a fitness coaching service:
  - the business description says so;
  - `chat.md` turns down off-topic questions;
  - the welcome message says it's an AI coach and how to reach a human (the support email).
- Write down the reasoning in case Meta asks.

### PR W2. WhatsApp connector (`src/channels/whatsapp/`)

**Route `/channels/whatsapp`:**
- `GET` answers the `hub.challenge` verification.
- `POST` checks `X-Hub-Signature-256` with the app secret, then skips repeats by message `id`.

**Incoming:** text, image, audio, `interactive.button_reply` and `list_reply` become `ChannelMessage`. Media is downloaded through the Graph API media URL.

**Sending:**
- Text uses WhatsApp formatting (`*bold*`, `_italic_`, no HTML), handled by `render.ts`.
- Up to 3 reply buttons.
- More than 3 options become a list of at most 10 rows.
- Views become a link button to the T7 page (no Mini Apps here).

**Read receipts and typing:** mark messages read and show a typing indicator while a turn runs.

**Capabilities:** buttons yes (max 3), list yes, Mini App no, texting first only inside the 24-hour window.

**W2 as built (18 Dec 2026), and where it differs from the text above**
- **Files:** `src/channels/whatsapp/{api,render,media,webhook,index}.ts`, the route `/channels/whatsapp` in `src/index.ts` (404 until all four secrets are set), `npm run whatsapp:check`, `tests/whatsapp.test.ts`.
- **Handshake and signature:** `GET` answers `hub.challenge` when `hub.verify_token` matches; `POST` is checked with HMAC-SHA256 of the exact body text against `X-Hub-Signature-256`, only deliveries for `WHATSAPP_PHONE_ID` are taken, a repeated message id is handled once, statuses and other objects are ignored. Work after the 200 runs in the background (like Telegram) and a failed send is logged with Meta's own words.
- **No slash menu in WhatsApp:** a message that is exactly a command word counts as that command (`today`, `week`, `streak`, `water 250`, `stop`, `resume`, `unlink`, `privacy`, `key`, `start`/`connect`, `cancel`); anything longer goes to the coach, or to the linking. The same plain commands, the same fixed "not connected" reply every time, the same pasted-key guard (it cannot delete the message, so it asks the person to), the same own-key rule (a person with a working key has the coach whatever `COACH_AI` says).
- **Linking:** by phone number, with the emailed code, exactly as in Telegram (`channel_identities.external_id` is the number). The wa.me link from Claude (`connect_chat_app` with `channel: whatsapp`) is not built: it needs the number and changes the tool list.
- **Views:** there is no Mini App, so each view is a button that opens the T7 page in the phone's browser (W2b below). Where links are not set up, `dashboard`, `mealplan` and `workout` answer with where they open (Telegram, Claude, ChatGPT).
- **Sending:** text split under 4,096 characters, `*bold*` and `_italic_` (anything left of `<b>`, `<i>` or `**x**` is converted), a confirmation as the whole action in text and then Yes and No buttons (their text is fixed and short: a button message holds only 1,024 characters). "typing…" is set with the read receipt when a message arrives that a model will answer.
- **The 24 hours:** every message from the person sets `last_inbound_at`; `canTextFirst` already lets reminders go only within 24 hours (after that they fall back to email until W3's templates), and a free-form send that Meta refuses with 131047 is dropped quietly.
- **Not built:** templates (W3), the opt-in question for reminders, lists, `wa.me` linking, WhatsApp Flows.

**Live test with Meta's test number (no business verification needed, W1 only for production):**
1. developers.facebook.com: a "Business" app with the WhatsApp product. API Setup shows the test number, its **Phone number ID** and a temporary token (24 hours). Add your own phone as a recipient (up to 5).
2. The app's **App secret** (Settings, Basic). Choose a **verify token**: any long random string.
3. `wrangler secret put` for `WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_PHONE_ID`, `WHATSAPP_VERIFY_TOKEN` (the route stays 404 until all four are set). `WHATSAPP_TOKEN=... WHATSAPP_PHONE_ID=... npm run whatsapp:check -w @fitwell/mcp` first: it asks Meta whether the token and the number belong together.
4. In Meta's console, WhatsApp, Configuration: callback URL `https://mcp.fitwell.fyi/channels/whatsapp`, the verify token, and subscribe the **messages** field.
5. From your phone write "start" to the test number, then your email, then the code. Then "today", "help", a photo and a voice note (with the coach on), "unlink".
6. A temporary token stops after 24 hours: for more, make a system user token (Business settings) with `whatsapp_business_messaging` and `whatsapp_business_management`.
7. **Before anyone else is invited:** the privacy notice has a WhatsApp paragraph (it appears once the four secrets are set): read it, it is legal text in your name.
**Meta's policy:** the plain companion (no AI) is an ordinary business bot. The AI coach on WhatsApp must stay a fitness coaching service for its own customers (see W1); a person on their own key is still the same coach, but check Meta's current AI-provider terms before turning it on for people.

### PR W2b. Views as links (19 Dec 2026)

WhatsApp has no Mini App, so every view is one message with one button ("Open") that opens the same page the Telegram Mini App uses, in the phone's browser. Nothing in the views changed: the page plays the same host, the same tools, the same player.

- **The pass:** `src/app/viewLink.ts`. A token `payload.signature` (HMAC-SHA256, key derived from `WHATSAPP_APP_SECRET` for this one use, so no new secret) holding the channel, the number and an expiry (3 hours: a workout can last two). It sits after the `#` of the address (`/app/view?v=...#link=<pass>`), so the browser never sends it to a server, it is in no log, and `Referrer-Policy: no-referrer` covers the rest. The page keeps it in `sessionStorage` for that tab (a reload works) and takes it off the address bar.
- **Who it lets in:** `/app/mcp` accepts `Authorization: link <pass>` next to `tma <initData>`. A valid pass names a WhatsApp number; the number must still be a linked identity, so `unlink` ends every link at once. The same view-only tool list applies.
- **The page without Telegram:** the page writes Telegram's script into itself only when the address has no `link=`, so a person from WhatsApp loads nothing third-party. Theme comes from the browser, links open with `window.open`, the player is full height as in Telegram.
- **Where they come from:** the plain commands (`dashboard`, `mealplan`, `workout`, and the button under `week`) and the views the coach offers with `open_view` (`CAPABILITIES.whatsapp.views` is now `link`). One pass is signed for a whole reply.
- **Known limits:** a link forwarded in the three hours works for whoever opens it (it is sent only into the person's own chat; single-use links would need a table and a migration); WhatsApp opens the browser outside the app, so there is no WhatsApp-side back button or theme. The privacy notice says all this in its WhatsApp paragraph.
- **Tests:** `tests/miniapp.test.ts` (the pass, the route), `tests/whatsapp.test.ts` (the buttons), `tests/miniapp-browser.test.ts` (the page in Chromium with no Telegram).

### PR W3. The 24-hour window and templates

**Tracking:** `channel_identities.last_inbound_at` tracks the window.

**Inside 24 hours:** ordinary replies and nudges.

**Outside 24 hours:** only approved templates. Submit:
- `weekly_summary_ready` (utility): "Your week in Fitwell is ready. Reply to see it."
- `log_reminder` (utility, may be classed as marketing): "It's been {{1}} days since your last log. Want to log something now?"
- `workout_due` (utility): "{{1}} is planned for today."

A reply re-opens the window, and the coach takes over from there.

**Cost:** templates are paid per message by category and country, and replies are paid too since Meta's 1 Oct 2026 pricing change. Log both in `coach_usage` (a new `channel_cost_micros` column).

**Opt-in:** asked during linking ("Can I message you reminders here?"), stored in `notify`, and required for any template.

### PR W4. Linking on WhatsApp

- `connect_chat_app` with `channel: whatsapp` returns `https://wa.me/<number>?text=CONNECT%20<token>`. The first message carries the token.
- From WhatsApp: same `/connect` web page as T4.
- WhatsApp identifies people by phone number, so the `external_id` is a phone number. Store it, mention it in the privacy notice, and delete it with the account.

*Phase 2 done when:* the same 30 evals pass on WhatsApp, a template nudge reaches someone outside the window, and the cost per active user (model plus Meta) is logged.

---

## Phase 3: iMessage

### PR I1. Choosing a provider

- Try LoopMessage and Sendblue in their free sandboxes (5 and 10 contacts) with the same connector code.
- **Pick on:**
  - webhook reliability and signing;
  - whether we can set the Name and Photo Sharing on a dedicated number (this is what makes it show as "Fitwell Coach");
  - typing indicators;
  - SMS fallback for Android;
  - price per number.
- Then one dedicated number for the beta (about $60–100/month).

### PR I2. iMessage connector (`src/channels/imessage/`)

- A provider-specific webhook check (shared secret or signature, whatever the provider offers), plus skipping repeats.
- **Incoming:** text, images, voice memos (sent to Whisper as in T5), tapback reactions (a 👍 on a confirmation counts as Yes).
- **Sending:** plain text only, with no formatting at all.
- **Buttons:** become a numbered question ("Reply 1 to log it, 2 to change the amount").
- **Views:** a link to the T7 page. iMessage shows it as a preview card, so each view type gets a static preview image (the existing `docs/images` shots).
- **Capabilities:** buttons no, link previews yes, texting first allowed on a dedicated number.

### PR I3. Branding and linking

- **First reply:** a contact card (vCard) with "Fitwell Coach" and the logo, so saving it makes the chat look like a contact.
- **Linking:** `connect_chat_app` with `channel: imessage` returns an `sms:<number>&body=CONNECT%20<token>` link, which opens Messages with the text ready. Same `/connect` page fallback.
- **Landing site:** a "Text the coach" button that uses the same `sms:` link on iPhone.

### PR I4. Watch for blocks

- Health check: a daily test message from a second number to the coach's number. Alert the admin email if it doesn't arrive within 10 minutes.
- If Apple blocks the number, nudges for iMessage users fall back to their other app or email.
- Optional, later: apply to Apple Messages for Business. Poke was approved as an AI agent in June 2026. The connector interface stays the same; only the webhook and send calls change.

*Phase 3 done when:* the 30 evals pass over iMessage, the contact card and branding show on a real iPhone, and the block health check has run for a week.

---

## Cross-cutting

**Tests:**
- Every connector has a fake for its app and recorded webhook payloads in `tests/fixtures/channels/`.
- Coach logic is tested with a fake Anthropic client that returns scripted tool calls.
- Real-model evals run by hand before each phase ships.

**Observability:** one log line per turn with channel, tool names, rounds, tokens and cost, but no message text. Errors are logged without content.

**Security:**
- Every webhook is authenticated before any work.
- Unknown senders never reach the model.
- Link tokens are hashed, single-use and short-lived.
- Mini App and view links are signed and expire after 15 minutes.
- The coach only ever uses the linked person's tools. Nothing in a message can switch to another person.
- Own API keys (T9) are only added through the signed page, stored encrypted, and stopped before the model or logs if pasted into a chat, whatever the provider.
- Only models that passed the evals can be picked. An untested model skipping an allergy warning is a safety problem, not a cost one.

**Cost tracking:** `coach_usage` is the single source. From T10 it has a row per model per person per day, and the daily `coach_cost` line shows what each model takes, which is what decision 2 needs.

## Order and size

| Phase | PRs | Rough effort | Can start |
|---|---|---|---|
| 1 Telegram | T1–T9a | 2–3 weeks, plus ~3 days for T9a | Now |
| Model routing and cost cuts | T10 | ~4 to 5 days, most of it evals | After the first week of beta data, or before it if the cost matters from day one |
| Own keys, more providers | T9b, then T9c | ~3 days each, mostly evals | T9b after the Telegram beta; T9c only on request |
| 2 WhatsApp | W1–W4 | ~1 week of code, plus Meta's approval time | W1 paperwork during the Telegram beta |
| 3 iMessage | I1–I4 | ~1 week | After the Telegram beta settles the model and limits |

T1–T4 and T8 are the minimum for a Telegram beta (T8 is the limits and the privacy notice, which a beta must not go without). T5–T7 can follow in any order, and have been built.

T9a needs T1 (the coach loop it puts behind `ModelProvider`) and T8 (the limit and the evals it relies on). Build the `ModelProvider` interface into T1 from the start if T9 is certain, so the loop isn't rewritten later. All of T9 works for WhatsApp and iMessage too, because the pasted-key guard sits in the shared connector path.
