-- Reminders and summaries by chat (T6). The weekly summary, the nudge and the assigned-workout reminder go to a person's chat app instead of email
-- once one is connected, unless they say otherwise; and there is one new reminder that only exists in chat: a short check-in on the local morning.
-- Both are off or automatic until the person asks, like every digest.
ALTER TABLE profiles ADD COLUMN digest_morning INTEGER NOT NULL DEFAULT 0;
-- auto: chat when a chat app is connected (and not paused with /stop), otherwise email. email: always email. both: chat and email.
ALTER TABLE profiles ADD COLUMN digest_via TEXT NOT NULL DEFAULT 'auto' CHECK (digest_via IN ('auto', 'email', 'both'));

-- The log that makes each digest go out once also knows the new kind. Rebuilt as in 0034 and 0035: every row is copied.
CREATE TABLE digest_log_new (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind    TEXT NOT NULL CHECK (kind IN ('weekly', 'nudge', 'assigned', 'coach', 'morning')),
  period  TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, kind, period)
);
INSERT INTO digest_log_new (user_id, kind, period, sent_at) SELECT user_id, kind, period, sent_at FROM digest_log;
DROP TABLE digest_log;
ALTER TABLE digest_log_new RENAME TO digest_log;
