CREATE TABLE app_people (
  id TEXT PRIMARY KEY NOT NULL,
  display_name TEXT NOT NULL
);
CREATE TABLE app_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  person_id TEXT NOT NULL REFERENCES app_people(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_by_person ON app_sessions(person_id);
CREATE INDEX sessions_by_expiry ON app_sessions(expires_at);
