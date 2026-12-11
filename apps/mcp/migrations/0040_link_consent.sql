-- Linking a chat account (T4) gets a third step for someone who has never signed in through Claude: after the emailed code, they accept the terms and
-- the privacy notice in the chat before the account is connected. The table only holds attempts of a few minutes, so it is simply made again.
DROP TABLE link_attempts;
CREATE TABLE link_attempts (
  channel      TEXT NOT NULL CHECK (channel IN ('telegram', 'whatsapp', 'imessage')),
  external_id  TEXT NOT NULL,
  display_name TEXT,
  step         TEXT NOT NULL CHECK (step IN ('email', 'code', 'consent')),
  email        TEXT,
  user_id      TEXT REFERENCES users (id) ON DELETE CASCADE,
  code_hash    TEXT,
  attempts     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  PRIMARY KEY (channel, external_id)
);
