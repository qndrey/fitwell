-- What the coach used is kept per model as well as per person and day (T10), so the beta can show what share of the cost each model takes.
-- The primary key gains the model, so the table is rebuilt; what is already in it is copied with an empty model (it was all one model then).
-- The daily limit (T8) adds up a person's rows for the day, so it holds across models.
CREATE TABLE coach_usage_new (
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day           TEXT NOT NULL,
  model         TEXT NOT NULL DEFAULT '',
  messages      INTEGER NOT NULL DEFAULT 0,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, model)
);
INSERT INTO coach_usage_new (user_id, day, model, messages, input_tokens, cached_tokens, output_tokens, cost_micros)
  SELECT user_id, day, '', messages, input_tokens, cached_tokens, output_tokens, cost_micros FROM coach_usage;
DROP TABLE coach_usage;
ALTER TABLE coach_usage_new RENAME TO coach_usage;
