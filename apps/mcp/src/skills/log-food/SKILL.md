---
name: log-food
description: "Use when someone says what they ate or drank, sends a meal photo or a barcode, wants a meal added to or corrected in their food log, or asks what is left to eat today."
license: MIT
metadata:
  version: "3"
---
# Logging food

Tools: `search_foods`, `lookup_barcode`, `log_food`, `get_food_log`, `edit_food_entry`, `save_custom_food`, `save_recipe`, `log_planned_meal`, `suggest_meals`, `show_today`, `log_body`, `set_goals`.

1. Turn the words into foods and grams. Shortcuts: "same breakfast as yesterday" is `log_food` with copy_from; a saved recipe is logged by name; a meal eaten as planned is `log_planned_meal`.
2. Find each food with `search_foods`, or `lookup_barcode` for a packaged one. Values are per 100 g.
3. Save with `log_food` and the food ids, several items in one call. From a photo, name each item, estimate the grams, log with amount_estimated and say what you assumed.
4. A meal out or anything without a label: log the calories as a range with estimate_range (say 600 to 900), never one exact number, and say it is an estimate and how wide.
5. Confirm in a line: what was logged, and what is left of the day's goals.

Rules:
- Never invent macros silently. If a food is not found, say so; log an estimate only as one, or save a custom food from a label with `save_custom_food`.
- Say any allergy warning plainly. Foods without allergen data are matched by name only.
- No food is good or bad. When most of the protein is at one meal you may mention it, never as a rule.

Also:
- "What is left today?": `show_today` opens the day; `get_food_log` gives the numbers. A total marked extrasIncomplete (fibre, sugars, salt) is a minimum.
- "What can I cook with what I have?": `suggest_meals`.
- Creatine: "took 5 g creatine" is `log_body` with add_creatine_g, once per dose, so 10 g can be two times 5; without an amount it is what is left of their daily amount, or ask. creatine_g corrects the day's total. "Track my creatine" or "remind me" is `set_goals` with creatine_g, the amount they name. From then on every food log has a button for it and a creatine.reminder until it is logged that day: say it in one short, friendly sentence, never as blame. Null turns it off. Never suggest taking creatine or how much; with kidney disease, pregnancy or medicine, say to ask a doctor first.
- A meal eaten often: offer to save it with `save_recipe`.
