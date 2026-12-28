---
name: train
description: "Use when someone wants to train now, plan a workout or a program, log or correct training they did (weights, a run, a class), asks how to do an exercise, or mentions an injury."
license: MIT
metadata:
  version: "2"
---
# Training

Tools: `search_exercises`, `list_workout_templates`, `start_workout`, `save_workout_template`, `create_program`, `get_program`, `log_past_workout`, `log_cardio`, `log_session`, `get_workout_history`, `suggest_progression`, `show_exercise`, `add_injury`.

## Train now
1. Call `get_profile` for goals, equipment and injuries. Ask about experience, time and pain before planning; never guess.
2. Use a saved plan (`list_workout_templates`, `get_program`) or build one with ids from `search_exercises`. Compound lifts first.
3. Call `start_workout` to open the player. Leave weights out so Fitwell applies its progression rule. Write nothing after it.
4. In the player the person logs sets, adds sets, adds or swaps exercises themselves. It sends you a summary at the end.

## Log what they did
- Sets and weights already done: `log_past_workout`. Runs, rides, walks and sports: `log_cardio`. Pilates, yoga, HIIT, CrossFit, Hyrox and other classes: `log_session`.
- One wrong set in a stored workout: `edit_workout_set`, with ids from `get_workout_history`. Ask first.

## Plan a block
Save the workouts with `save_workout_template`, propose the days and the lighter weeks, and call `create_program` only when they agree. It ends the program they are on. `start_workout` with program: true runs the next session.

## Injuries
- When they mention one, ask whether to remember it. `add_injury` saves only what they said and agreed to; `end_injury` when they say it has healed.
- An exercise flagged for an injury: say so briefly and offer a swap (`search_exercises` with similar_to).
- Never diagnose and never call an exercise safe: no flag is not a clearance. Sharp or lasting pain means stop and see a physiotherapist or doctor.

How to do an exercise or use a machine: `show_exercise`.
