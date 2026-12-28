# Plan: what else MCP apps and desktop agents allow, and whether it improves quality

Nothing here is built except step 0. Each item gets a yes or no from evidence before any feature work.

## 0. App check (built, temporary)

Ask Claude to "check what this app supports" (`check_app_support`). Tap **Try** on each row, then **Send results to chat**. Do it in each app used: phone, desktop, web, and ChatGPT. After "Tell the chat what is on screen", ask "what is the code word?".

Record the answers here:

| Feature | Phone (iOS, 28 December 2026) | Desktop | Web |
|---|---|---|---|
| Picture-in-picture | No: only inline and fullscreen are offered | | |
| Full screen | Yes | | |
| Model completions (sampling) | No: method not found | | |
| Chat reads the view's context | Sent; the answer to "what is the code word?" not recorded | | |
| Microphone / speech to text | Microphone yes; speech recognition refused | | |
| Camera | Yes | | |
| Location | Yes | | |
| Sound / vibration / screen awake | Sound played and heard; no vibration; screen wake lock blocked | | |
| Clipboard | Yes | | |
| Drag with a finger | In full screen only; in the chat the swipe scrolls it | | |

So on the phone: no picture-in-picture rest timer and no answers from the model inside a card. Scanning a barcode in the food view is possible. Voice logging would need the recording transcribed on the server.

Remove the tool, the view and this step once the table is full, and before a directory submission.

## 1. Quality of what exists (first)

These need no new host features.

| Item | How to investigate | Done when |
|---|---|---|
| Real-device pass | Run a whole workout, log a meal and tick a shopping list on the phone; note every snag with a screenshot | Each snag is fixed or written down |
| Player in the chat | Check dragging, swiping between cards, the keyboard over inputs, a rest timer after leaving the app | A list of what only works in full screen |
| Failures | Turn the network off while logging a set, adding and reordering | Nothing is lost silently |
| Speed | Time from asking to a usable view, and the size of each built view | A budget per view, checked in a test |
| Accessibility | VoiceOver on the player and Today; large text | No unnamed control, nothing clipped |
| Tool choice | Ask 20 everyday questions in new chats; record the tool picked | Wrong picks fixed in tool descriptions or skills, and added to evals |
| Dated tests | Search tests for fixed dates read through a moving window (one expired on 28 December 2026) | None left |

## 2. Features that depend on the app check

| Feature | Needs | If yes | If no |
|---|---|---|---|
| Rest timer beside the chat | Picture-in-picture that keeps counting | A small PiP layout of the player | Keep the current bar |
| "Swap this" or "why this weight?" in the player | Sampling | Answer in the card, with the person's consent | Send a message to the chat, as now |
| Say "8 reps at 60" | Speech to text | Voice logging with a confirm step | Skip |
| Scan food in the view | Camera | Barcode to `lookup_barcode` | Photo in the chat, as now |
| Claude knows the current set | Context updates reach the model | Update on each card | Skip |

## 3. Server features (no view)

For each: check the client supports it, then decide.

- **Prompts:** ready commands ("Start today's workout", "Plan my week"). Compare with the skills already served; add only if they show up somewhere skills do not.
- **Elicitation:** a small form for a portion size or a confirmation. Find a case where a chat question is clearly worse.
- **Resources:** program and history as attachments. Find one task where attaching beats a tool call.

## 4. Desktop agent apps

- **Scheduled weekly review and shopping list:** write the prompt, run it for two weeks, judge whether the result is read.
- **Calendar and notes through other connectors:** try "put this week's workouts in my calendar" as is; if it works, add it to the `plan-week` skill.
- **Plugin:** connector plus skills in one install; see the open part of the skills plan.
- **Desktop extension (`.mcpb`):** only for importing Apple Health or Garmin exports. First ask whether anyone needs it.

## Order

0, then 1, then whatever step 0 allows from 2. Sections 3 and 4 are small trials that fit in between.
