-- Admins look after the group: its link, lost passkeys and removals. Set by the "Invite" GitHub workflow.
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;

-- The name without accents or capitals, from nameKey in packages/core. NOCASE only knows unaccented letters.
ALTER TABLE users ADD COLUMN name_key TEXT NOT NULL DEFAULT '';
DROP INDEX users_by_name;
CREATE UNIQUE INDEX users_by_name ON users(name_key);

CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  public_key BLOB NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX passkeys_by_user ON passkeys(user_id);

-- Only a hash of the session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_by_expiry ON sessions(expires_at);
CREATE INDEX sessions_by_user ON sessions(user_id);

-- The one link neighbours join with. Kept readable, so that an admin can share it again. It only lets
-- someone create a new account.
CREATE TABLE group_link (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- A personal link, for one use: a first admin, or a new passkey for an existing account. Only a hash of its
-- token is stored.
CREATE TABLE invitations (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL
);

-- Challenges live for a few minutes and are deleted when used. Those for a registration say who it is for, and
-- which link allowed it.
CREATE TABLE auth_challenges (
  challenge TEXT PRIMARY KEY,
  purpose TEXT NOT NULL CHECK (purpose IN ('login', 'join', 'invitation')),
  link TEXT,
  user_id TEXT,
  display_name TEXT,
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_challenges_by_expiry ON auth_challenges(expires_at);
