CREATE TABLE IF NOT EXISTS responders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  trigger text NOT NULL,
  match_mode varchar(16) NOT NULL
    CHECK (match_mode IN ('contains', 'word', 'starts', 'ends', 'exact', 'regex')),
  response_script text NOT NULL CHECK (char_length(response_script) BETWEEN 1 AND 12000),
  flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  allowed_role_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  denied_role_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  allowed_channel_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  denied_channel_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  use_count bigint NOT NULL DEFAULT 0,
  paused_reason text,
  last_used_at timestamptz,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, trigger, match_mode)
);

CREATE INDEX IF NOT EXISTS responders_active_idx
  ON responders (bot_id, guild_id, match_mode)
  WHERE paused_reason IS NULL;

CREATE TABLE IF NOT EXISTS auto_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  trigger_kind varchar(16) NOT NULL CHECK (trigger_kind IN ('keyword', 'event', 'channel')),
  trigger_value text NOT NULL,
  emoji jsonb NOT NULL CHECK (jsonb_array_length(emoji) BETWEEN 1 AND 15),
  channel_id bigint,
  paused_reason text,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, trigger_kind, trigger_value, channel_id)
);

COMMENT ON TABLE responders IS
  'Server-authored response scripts; retained until deleted and removed with server data.';
COMMENT ON TABLE auto_reactions IS
  'Server-configured reaction triggers; retained with module configuration.';
