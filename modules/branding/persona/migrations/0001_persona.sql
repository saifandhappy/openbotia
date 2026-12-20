CREATE TABLE persona_profiles (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  nickname varchar(32),
  avatar_asset_id uuid,
  banner_asset_id uuid,
  bio varchar(190),
  name_font varchar(16) NOT NULL DEFAULT 'default',
  name_effect varchar(16) NOT NULL DEFAULT 'none',
  primary_colour varchar(7) NOT NULL DEFAULT '#5865F2',
  secondary_colour varchar(7) NOT NULL DEFAULT '#FFFFFF',
  theme varchar(64) NOT NULL DEFAULT 'default',
  tone varchar(16) NOT NULL DEFAULT 'neutral',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);
