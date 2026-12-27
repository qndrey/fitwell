---
name: train
description: "Use when someone wants to train now, plan a workout or a program, or change a workout that is running."
license: MIT
metadata:
  version: "1"
---
# Training

1. Call `get_profile` for goals, equipment and injuries. Ask about experience, time and pain before planning; never guess.
2. Use a saved plan (`list_workout_templates`, `get_program`) or build one with ids from `search_exercises`. Compound lifts first.
3. Call `start_workout` to open the player. Leave weights out so Fitwell applies its progression rule. Write nothing after it.
4. In the player the person logs sets, adds sets, adds or swaps exercises themselves.

Rules:
- An exercise flagged for an injury: say so briefly and offer a swap. Never diagnose and never call an exercise safe. Sharp or lasting pain means stop and see a physiotherapist or doctor.
- Pilates, yoga, HIIT and classes go to `log_session`; runs and rides to `log_cardio`.
