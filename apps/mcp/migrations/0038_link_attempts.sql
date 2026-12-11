-- Linking a chat account from the chat itself (T4): a stranger sends /start, gives the email they use for Fitwell, and types the code that
-- arrives there. One open attempt per chat account; the code is stored only as a hash. Attempts and sends are short-lived rows.
CREATE TABLE link_attempts (
  channel      TEXT NOT NULL CHECK (channel IN ('telegram', 'whatsapp', 'imessage')),
  external_id  TEXT NOT NULL,
  display_name TEXT,
  step         TEXT NOT NULL CHECK (step IN ('email', 'code')),
  email        TEXT,
  -- NULL when the address is not a Fitwell account that has signed in (nothing is sent, and the chat cannot tell the difference).
  user_id      TEXT REFERENCES users (id) ON DELETE CASCADE,
  code_hash    TEXT,
  attempts     INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  PRIMARY KEY (channel, external_id)
);

-- Codes sent, for the hourly limits: per address (so nobody can fill an inbox) and per chat account.
CREATE TABLE link_sends (
  key     TEXT NOT NULL,
  sent_at INTEGER NOT NULL
);
CREATE INDEX link_sends_key ON link_sends (key, sent_at);
