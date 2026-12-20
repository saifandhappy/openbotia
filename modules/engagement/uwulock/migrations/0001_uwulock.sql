CREATE TABLE IF NOT EXISTS uwulocks (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  setter_id bigint NOT NULL,
  style varchar(64) NOT NULL,
  intensity integer NOT NULL CHECK (intensity BETWEEN 1 AND 5),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (bot_id, guild_id, member_id),
  CHECK (expires_at > created_at)
);

CREATE TABLE IF NOT EXISTS uwulock_protected (
  bot_id uuid NOT NULL,
  guild_id bigint,
  subject_type varchar(8) NOT NULL CHECK (subject_type IN ('member', 'role')),
  subject_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, subject_type, subject_id)
);

CREATE TABLE IF NOT EXISTS uwulock_optouts (
  member_id bigint PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS uwulock_styles (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  name varchar(64) NOT NULL,
  rules jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, name),
  CHECK (jsonb_typeof(rules) = 'array')
);

CREATE TABLE IF NOT EXISTS uwulock_rewrite_audit (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  member_id bigint NOT NULL,
  lock_setter_id bigint,
  source varchar(8) NOT NULL CHECK (source IN ('lock', 'roulette')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS uwulocks_expiry_idx
  ON uwulocks (expires_at);
CREATE INDEX IF NOT EXISTS uwulock_audit_rate_idx
  ON uwulock_rewrite_audit (bot_id, guild_id, created_at);

COMMENT ON TABLE uwulock_rewrite_audit IS
  'Audit metadata only. Original message text is sent to the configured server log and never stored here.';
