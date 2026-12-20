CREATE TABLE IF NOT EXISTS sticky_messages (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  script text NOT NULL CHECK (char_length(script) BETWEEN 1 AND 12000),
  mode varchar(16) NOT NULL CHECK (mode IN ('messages', 'time')),
  threshold_value integer NOT NULL CHECK (threshold_value > 0),
  debounce_seconds integer NOT NULL DEFAULT 5 CHECK (debounce_seconds >= 3),
  current_post_id bigint,
  paused boolean NOT NULL DEFAULT false,
  messages_since_post integer NOT NULL DEFAULT 0,
  last_reposted_at timestamptz,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, channel_id)
);

CREATE INDEX IF NOT EXISTS sticky_messages_pending_idx
  ON sticky_messages (bot_id, guild_id, paused, last_reposted_at);

COMMENT ON TABLE sticky_messages IS
  'One persistent sticky script per channel; configuration is removed with server data.';
