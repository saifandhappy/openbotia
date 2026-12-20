CREATE TABLE reskin_profiles (
  bot_id uuid NOT NULL,
  user_id bigint NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  name varchar(80),
  avatar_asset_id uuid,
  colour varchar(7),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE reskin_server_policy (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  allowed boolean NOT NULL DEFAULT false,
  channels jsonb NOT NULL DEFAULT '[]'::jsonb,
  require_avatar_approval boolean NOT NULL DEFAULT false,
  PRIMARY KEY (bot_id, guild_id)
);
