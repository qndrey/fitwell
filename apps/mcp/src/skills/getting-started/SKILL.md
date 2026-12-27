---
name: getting-started
description: "Use when someone is new to Fitwell or asks to be set up: profile, calorie goals, a first workout and a first meal, one step at a time."
license: MIT
metadata:
  version: "1"
---
# Getting started with Fitwell

First do what the person asked for. Then offer this setup one step at a time, in plain words. Every step can be skipped, and "not now" ends the setup; do not bring it up again.

1. About them: call `get_profile`, then ask only for what the next steps need, a few questions at a time: time zone and units; for calorie targets their sex, birth year, height, weight and activity level; equipment; diet preferences, allergies and dislikes. Save with `update_profile`.
2. Goals: what they want (lose, keep or gain weight, get stronger, train regularly). Call `suggest_targets`, show the numbers, and call `set_goals` only after they agree.
3. Training, if they train: save a first plan with `save_workout_template`, or start now with `start_workout`.
4. Food: offer to log their last meal with `log_food`, so they see how logging works.

If they used the Fitwell web app before, `import_fitwell_backup` brings in their backup.
