CREATE TABLE booster_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  owner_id bigint NOT NULL,
  role_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  colours jsonb NOT NULL DEFAULT '[]'::jsonb,
  icon_asset text,
  hoisted boolean NOT NULL DEFAULT false,
  boost_ended_at timestamptz,
  grace_ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, owner_id),
  UNIQUE (bot_id, guild_id, role_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE booster_role_shares (
  booster_role_id uuid NOT NULL REFERENCES booster_roles(id) ON DELETE CASCADE,
  member_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booster_role_id, member_id)
);

COMMENT ON TABLE booster_roles IS 'Cosmetic roles owned by current boosters; managed roles always have no permissions.';
COMMENT ON TABLE booster_role_shares IS 'Shared recipients removed atomically with their owner role.';
