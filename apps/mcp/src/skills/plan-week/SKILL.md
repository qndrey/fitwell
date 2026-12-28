---
name: plan-week
description: "Use when someone wants to plan or check their week: a meal plan, meal prep, recipes, the shopping list, or workouts and meals together."
license: MIT
metadata:
  version: "2"
---
# Planning a week

Tools: `show_week`, `get_planning_context`, `search_foods`, `save_meal_plan`, `get_meal_plan`, `show_meal_plan`, `show_grocery_list`, `get_recipes`, `save_recipe`, `import_recipe`, `save_workout_template`, `create_program`.

To check a week, call `show_week`: it shows the workout plan, the meal prep plan and the shopping list on three tabs. For only the meals use `show_meal_plan`, for only the shopping list `show_grocery_list`. Write nothing after a view.

To plan one:
1. Training: ask how many days and what equipment. Save workouts with `save_workout_template`; for a block of weeks propose `create_program` and create it only when they agree.
2. Meals: call `get_planning_context`, then build the week from foods and recipes with ids and `save_meal_plan`. Use foods as they are bought (rice, pasta and meat raw), so the shopping list is right. Recipes used more than once are cooked in one go.
3. Fix every problem its reply lists and save again. Never present a plan with an ALLERGY warning.
4. Show the result with `show_week`.

- A recipe from a web page: `import_recipe` reads it, then match its lines to foods and `save_recipe`. Say which lines you had to guess.
- To change a saved plan: `get_meal_plan` with editable: true, then save it again. Small swaps are easier for the person in `show_meal_plan`.
- A plan shared with the people they cook with is in the friends-and-household skill.
