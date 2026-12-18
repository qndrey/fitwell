-- A person's own API key for the chat coach (docs/plan-messaging-channels.md, T9a). Only Anthropic keys so far; the column leaves room for others.
-- Deleted with the person (ON DELETE CASCADE from users), and never read back: the key is decrypted only inside the turn that uses it.
CREATE TABLE coach_keys (
  user_id    TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  provider   TEXT NOT NULL CHECK (provider IN ('anthropic')),
  -- AES-GCM with the server's KEY_ENCRYPTION_KEY, bound to the person (their id is the additional data), both base64.
  ciphertext TEXT NOT NULL,
  iv         TEXT NOT NULL,
  -- The only part of the key that is ever shown.
  last4      TEXT NOT NULL,
  -- 'auto' (our routing between a fast and a smart model) or a model of the tested list (src/coach/providers/models.ts).
  model      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_ok_at INTEGER,
  -- Set when the provider refused the key (revoked, no credit): the key is not used until it is saved again.
  last_error TEXT
);

-- The one-time links that open the page where a key is added (/settings/key): the key never goes through a chat message. Only the hash is kept.
CREATE TABLE key_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  -- Tries at saving a key with this link (each one makes a call to the provider): a few, then the link is dead.
  attempts   INTEGER NOT NULL DEFAULT 0,
  used_at    INTEGER
);
CREATE INDEX key_tokens_user ON key_tokens (user_id, created_at);
