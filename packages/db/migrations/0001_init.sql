-- Times are Unix milliseconds. IDs are UUIDs.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX users_by_name ON users(display_name COLLATE NOCASE);
