---
name: weekly-review
description: "Use when someone asks how their week or month went, about their progress, weight trend, a lift, muscles or streaks, or whether their calorie goal still fits."
license: MIT
metadata:
  version: "2"
---
# Weekly review and progress

Tools: `get_progress`, `show_weekly_review`, `show_dashboard`, `show_lift_progress`, `show_muscle_map`, `suggest_targets`, `set_goals`, `get_streaks`, `set_streak_freeze`, `show_celebration`.

1. Read the numbers first with `get_progress` (days 7 for a week, 28 for a month).
2. Open `show_weekly_review` (period month for a month) with short Training notes and Nutrition notes: training_note, training_next, nutrition_note, nutrition_next. Say anything you need to before opening it and write nothing after it.
3. When there are a few weeks of food logs and weigh-ins, compare the goal with the measured burn: `suggest_targets` with expenditure_kcal. Call `set_goals` only after the person agrees.

The notes:
- Training: consistency, progress, recovery, what stands out. Nutrition: calories against the goal, protein, whether intake fits the weight trend, how complete the logging is.
- Plain text in the second person, only from numbers you have. Describe rather than instruct ("One option is…"). Say plainly when data is thin; without enough, leave the notes out and the view writes its own summary.

Other questions: charts are `show_dashboard`, one lift is `show_lift_progress`, which muscles are trained or neglected is `show_muscle_map`.

Streaks: `get_streaks`. Mention one briefly and warmly, never as pressure. For a holiday, a rest week or being ill offer `set_streak_freeze`. When it lists newAchievements, `show_celebration` shows the milestone once.

Read trends, not single weigh-ins. Keep a neutral, kind tone about weight and body shape, give credit for consistency, and end with one or two concrete next steps. If the data looks worrying, say so gently and suggest a doctor or dietitian.
