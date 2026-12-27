---
name: plan-week
description: "Use when someone wants to plan or check their week: workouts, meal prep and the shopping list."
license: MIT
metadata:
  version: "1"
---
# Planning a week

To check a week, call `show_week`: it shows the workout plan, the meal prep plan and the shopping list on three tabs. Write nothing after it.

To plan one:
1. Training: ask how many days and what equipment. Save workouts with `save_workout_template`; for a block of weeks propose `create_program` and create it only when they agree.
2. Meals: call `get_planning_context`, then build the week from foods and recipes with ids and `save_meal_plan`. Recipes used more than once are cooked in one go.
3. Fix every problem its reply lists and save again. Never present a plan with an ALLERGY warning.
4. Show the result with `show_week`.
