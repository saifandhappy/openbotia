CREATE TABLE IF NOT EXISTS snipe_settings (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  allowed_role_id bigint,
  entries_per_channel integer NOT NULL DEFAULT 10 CHECK (entries_per_channel BETWEEN 1 AND 50),
  lifetime_seconds integer NOT NULL DEFAULT 7200 CHECK (lifetime_seconds BETWEEN 1 AND 86400),
  allow_bots boolean NOT NULL DEFAULT false,
  excluded_channel_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);

CREATE TABLE IF NOT EXISTS snipe_optouts (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  opted_out_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

COMMENT ON TABLE snipe_settings IS
  'Durable privacy and access policy for snipe; sniped message entries are never stored here.';
COMMENT ON TABLE snipe_optouts IS
  'Personal opt-out from snipe capture; retained until the member opts in or erases data.';
