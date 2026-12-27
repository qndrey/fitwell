# UX audit: all extension app views

27 Dec 2026. One design-critique pass by a general-purpose agent acting as UX designer, over renders of every view with demo data at 375 px (light, some dark) and the view source. The Telegram Mini App shell was reviewed from source only. Paths are relative to `apps/mcp/`.

## Verdict

The base is calm and legible and dark mode is mostly sound, but the views did not feel like one product: actions looked like labels, "eaten" buttons looked like "eaten" states, four different tab styles, and "Ask Claude" controls that did nothing in the Mini App.

## Fixed in this pass

| Area | Problem | Fix |
|---|---|---|
| Meal plan, Today | The "✓ Eaten" button looked the same as the eaten state. | Button "Ate it", state "✓ Logged". |
| All views with actions | Buttons were grey text. | `.quiet.action`: a flat tint. |
| Week | Could open on next week and hide this week. | Opens on this week. |
| Week, next week | Showed "Done this week" and "Start the next session". | Both hidden; a note says a program runs session by session. |
| Week, meal plan | Past days filled the screen first. | Past days are one line until opened; today is marked. |
| Week shopping | Read the personal list on a household week; no cooked-weight tag. | Uses the household list and its ticks; tag added. |
| Mini App | "Ask Claude" and "send to Claude" did nothing. | Hidden or reworded (`ui/shared/chat.ts`). |
| Player | "+ Add exercise" only on the first and last cards. | Also on each exercise card. |
| Player | Additions could not be undone; a saved workout was added on one tap. | "Undo added set/exercise" while nothing of it is logged (`remove_from_workout`); saved workouts need a second tap. |
| Player | The add panel opened empty. | Shows exercises trained in the last 60 days. |
| Player | Workout name cut off; overview rows ran together; "warm-ups 1 and 2 and 3". | Full name on the overview; target and last time on separate lines; "4 warm-ups". |
| Food, shopping | Long food names cut off with the grams; long meal strings truncated. | Names wrap; "For 7 meals". |
| Muscle map | Rows had no sign they open, 40 px high. | Chevron, 44 px. |

## Second pass: the open items, and one look across the views

| Area | Change |
|---|---|
| All views | One page frame: the same title size, header, cards and action buttons (`ui/shared/panel.css`). Week, shopping and food moved onto it. "Fiber" spelled one way. |
| Weekly review | 9 tabs to 6: the written notes sit under Food and Training, Energy under Body. |
| Dashboard | 8 tabs to 6: Energy under Weight, Volume under Training. |
| Telegram | Week plan and shopping list open with `/plan` and `/shopping`. |
| Food | Undo on "Meal logged" (`remove_logged_food`). |
| Exercise guide | Demo video first, then two steps and "All n steps". |
| Meal plan | Six swap choices at a time, one per row; notes that repeat are one line with the days. |
| Week | Each saved workout has its own Start. |
| Player | "beat last: +2.5 kg" is now "+2.5 kg on last time". |
| Muscle map | "Not trained" is a hollow swatch. |

## Left as it is

A program's sessions can only be started in order: progress is counted as sessions done, so starting a later one would repeat it next time.
