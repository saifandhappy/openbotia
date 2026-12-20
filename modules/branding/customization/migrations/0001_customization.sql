CREATE TABLE customization_profiles (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  nickname varchar(32),
  avatar_asset text,
  banner_asset text,
  bio varchar(190),
  name_font varchar(32) NOT NULL DEFAULT 'default',
  name_effect varchar(32) NOT NULL DEFAULT 'none',
  profile_colours jsonb NOT NULL DEFAULT '[]'::jsonb,
  theme jsonb NOT NULL DEFAULT '{}'::jsonb,
  tone varchar(24) NOT NULL DEFAULT 'neutral',
  persona varchar(24) NOT NULL DEFAULT 'neutral',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

COMMENT ON TABLE customization_profiles IS
  'Per-server bot profile and reply theme; retained with server configuration.';
