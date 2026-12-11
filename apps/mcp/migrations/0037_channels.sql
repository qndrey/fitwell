-- Chat apps (Telegram, WhatsApp, iMessage): the coach texts with people outside Claude (docs/plan-messaging-channels.md, T2).
-- Conventions as before: text UUID ids, times in ms since epoch, days as 'YYYY-MM-DD' in the person's own time zone. Every row that
-- belongs to a person is deleted with them (ON DELETE CASCADE from users).

-- Who is who in each app. One chat account links to one Fitwell person and a person has one account per app, so linking again
-- moves the link. external_id is the app's own id (a Telegram user id, a phone number).
CREATE TABLE channel_identities (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  channel         TEXT NOT NULL CHECK (channel IN ('telegram', 'whatsapp', 'imessage')),
  external_id     TEXT NOT NULL,
  display_name    TEXT,
  linked_at       INTEGER NOT NULL,
  -- The last message from the person: WhatsApp only allows free-form replies and nudges within 24 hours of it.
  last_inbound_at INTEGER,
  -- Nudges and digests by chat (0 = none: /stop). Off until the person says yes where the app needs it (WhatsApp).
  notify          INTEGER NOT NULL DEFAULT 1 CHECK (notify IN (0, 1)),
  UNIQUE (channel, external_id),
  UNIQUE (user_id, channel)
);

-- One-time codes that link a chat account to a person (the link opened from Claude: t.me/<bot>?start=<token>). Only the hash is kept.
CREATE TABLE link_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  channel    TEXT NOT NULL CHECK (channel IN ('telegram', 'whatsapp', 'imessage')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);
CREATE INDEX link_tokens_user ON link_tokens (user_id, created_at);

-- Messages the apps already delivered once (they retry a webhook that was slow to answer): the same update is handled only once.
-- Rows older than a week are deleted by the cron.
CREATE TABLE channel_inbox (
  channel     TEXT NOT NULL,
  update_id   TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (channel, update_id)
);
CREATE INDEX channel_inbox_age ON channel_inbox (received_at);

-- What the coach used per person and day (the free daily allowance and the cost per active user are read from it).
CREATE TABLE coach_usage (
  user_id       TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  day           TEXT NOT NULL,
  messages      INTEGER NOT NULL DEFAULT 0,
  input_tokens  INTEGER NOT NULL DEFAULT 0,
  cached_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  -- Millionths of a dollar on our own key; NULL parts are not added (a model without a known price).
  cost_micros   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);
