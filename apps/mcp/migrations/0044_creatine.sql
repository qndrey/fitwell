-- Creatine: the grams taken on a day, and the usual daily amount. NULL in goals = the person does not track it, and nothing about it is shown.
-- Additive. Apply before the code is deployed: set_goals and log_body write these columns.
ALTER TABLE daily_metrics ADD COLUMN creatine_g REAL;
ALTER TABLE goals ADD COLUMN creatine_g REAL;
