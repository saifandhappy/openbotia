CREATE TABLE auto_role_configuration (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  configuration jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);

CREATE TABLE auto_role_sticky (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id varchar(64) NOT NULL,
  role_ids jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

CREATE INDEX auto_role_sticky_expiry_idx ON auto_role_sticky (expires_at);
