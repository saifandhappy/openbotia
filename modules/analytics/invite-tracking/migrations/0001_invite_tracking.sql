CREATE TABLE invite_cache (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  code varchar(100) NOT NULL,
  inviter_id bigint,
  uses integer NOT NULL,
  max_uses integer,
  expires_at timestamptz,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, code),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (uses >= 0)
);

CREATE TABLE invite_joins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  inviter_id bigint,
  invite_code varchar(100),
  source varchar(24) NOT NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  fake boolean NOT NULL DEFAULT false,
  fake_reason varchar(64),
  uncertainty boolean NOT NULL DEFAULT false,
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (source IN ('invite', 'vanity', 'discovery', 'oauth', 'unknown', 'uncertain')),
  CHECK (fake_reason IS NULL OR length(fake_reason) <= 64)
);

CREATE INDEX invite_joins_inviter_idx
  ON invite_joins (bot_id, guild_id, inviter_id, joined_at);
CREATE INDEX invite_joins_member_idx
  ON invite_joins (bot_id, guild_id, member_id, joined_at DESC);

CREATE TABLE invite_bonus (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  amount integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE invite_rewards (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  threshold integer NOT NULL,
  role_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, threshold, role_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (threshold >= 0)
);

COMMENT ON TABLE invite_cache IS 'Short-lived Discord invite counters, refreshed on gateway and join events.';
COMMENT ON TABLE invite_joins IS 'Attribution history; best effort and included in member data exports.';
