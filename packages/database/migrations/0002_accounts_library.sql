-- One row per API installation. It exists once its files have been imported.
CREATE TABLE installations (
  name text PRIMARY KEY,
  session_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  installation text NOT NULL REFERENCES installations(name),
  email text NOT NULL,
  name text NOT NULL,
  salt text NOT NULL,
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (installation, email)
);

CREATE TABLE sessions (
  position bigserial PRIMARY KEY,
  hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires bigint NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);

CREATE TABLE bookmarks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  url text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE INDEX bookmarks_user_idx ON bookmarks(user_id, created_at);

CREATE TABLE designs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  item jsonb NOT NULL
);
CREATE INDEX designs_user_idx ON designs(user_id);
