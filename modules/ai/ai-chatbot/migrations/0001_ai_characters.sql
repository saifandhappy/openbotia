CREATE TABLE ai_characters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  name varchar(80) NOT NULL,
  avatar_asset_id uuid,
  personality text NOT NULL,
  trigger varchar(16) NOT NULL CHECK (trigger IN ('mention', 'reply', 'always', 'keyword')),
  keyword varchar(100),
  paused boolean NOT NULL DEFAULT false,
  content_setting varchar(16) NOT NULL DEFAULT 'general',
  cooldown_ms integer NOT NULL DEFAULT 5000,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, name)
);

CREATE TABLE ai_character_channels (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  character_id uuid NOT NULL REFERENCES ai_characters(id) ON DELETE CASCADE,
  channel_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, character_id, channel_id)
);

CREATE INDEX ai_character_channels_tenant_idx
  ON ai_character_channels (bot_id, guild_id, channel_id);
