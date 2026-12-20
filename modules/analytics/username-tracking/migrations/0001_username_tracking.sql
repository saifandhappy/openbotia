CREATE TABLE IF NOT EXISTS username_tracker_channels (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  kind varchar(16) NOT NULL CHECK (kind IN ('username', 'vanity')),
  channel_id bigint NOT NULL,
  maximum_length integer CHECK (maximum_length > 0),
  contains_pattern varchar(128),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, kind, channel_id)
);

CREATE TABLE IF NOT EXISTS username_history_preferences (
  member_id bigint PRIMARY KEY,
  history_opted_in boolean NOT NULL DEFAULT false,
  opted_out boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS username_history (
  id uuid PRIMARY KEY,
  member_id bigint NOT NULL,
  username varchar(64) NOT NULL,
  changed_at timestamptz NOT NULL,
  source_shared_guild_count integer NOT NULL CHECK (source_shared_guild_count >= 0)
);

CREATE TABLE IF NOT EXISTS avatar_history (
  id uuid PRIMARY KEY,
  member_id bigint NOT NULL,
  object_key text NOT NULL,
  captured_at timestamptz NOT NULL,
  UNIQUE (member_id, object_key)
);

CREATE INDEX IF NOT EXISTS username_history_member_idx
  ON username_history (member_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS avatar_history_member_idx
  ON avatar_history (member_id, captured_at DESC);

COMMENT ON TABLE username_history IS
  'High-risk global history: only written after policy approval and explicit member opt-in.';
COMMENT ON TABLE username_tracker_channels IS
  'Delayed feed state. Outbound posts intentionally contain a freed value, never holder identity.';
