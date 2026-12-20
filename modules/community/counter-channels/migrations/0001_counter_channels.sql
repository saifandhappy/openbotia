CREATE TABLE IF NOT EXISTS counter_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  counter_type varchar(32) NOT NULL
    CHECK (
      counter_type IN (
        'members', 'humans', 'bots', 'boosts', 'boosters', 'role', 'online',
        'voice', 'channels', 'roles', 'bans', 'goal'
      )
    ),
  role_id bigint,
  goal_target bigint CHECK (goal_target > 0),
  goal_source jsonb,
  name_template varchar(200) NOT NULL,
  update_interval_ms bigint NOT NULL DEFAULT 600000 CHECK (update_interval_ms >= 300000),
  last_value bigint,
  last_rename_at timestamptz,
  recent_rename_times jsonb NOT NULL DEFAULT '[]'::jsonb,
  approximate boolean NOT NULL DEFAULT false,
  paused_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, channel_id)
);

CREATE INDEX IF NOT EXISTS counter_channels_due_idx
  ON counter_channels (bot_id, guild_id, last_rename_at, paused_reason);

COMMENT ON TABLE counter_channels IS
  'Live-count channel policy and rate-limit state; retained until removed and scrubbed with server data.';
