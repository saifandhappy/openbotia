CREATE TABLE automod_configuration (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  configuration jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);

CREATE TABLE automod_violations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id varchar(64) NOT NULL,
  filter varchar(24) NOT NULL,
  excerpt varchar(240) NOT NULL,
  action varchar(16) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX automod_violations_window_idx
  ON automod_violations (bot_id, guild_id, member_id, filter, created_at DESC);
