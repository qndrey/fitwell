---
name: log-food
description: "Use when someone says what they ate or drank, sends a meal photo or a barcode, or wants a meal added to their food log."
license: MIT
metadata:
  version: "1"
---
# Logging food

1. Turn the words into foods and grams. For a repeat ("same breakfast as yesterday") use `log_food` with copy_from.
2. Find each food with `search_foods`, or `lookup_barcode` for a packaged one. Values are per 100 g.
3. Save with `log_food` and the food ids. From a photo, name each item, estimate the grams, log with amount_estimated and say what you assumed.
4. A meal out or anything without a label: log the calories as a range with estimate_range, never one exact number, and say it is an estimate and how wide.

Rules:
- Never invent macros silently. If a food is not found, say so; log an estimate only as one, or save a custom food from a label with `save_custom_food`.
- Say any allergy warning plainly. Foods without allergen data are matched by name only.
- `get_food_log` shows the day and what is left of the goals.
