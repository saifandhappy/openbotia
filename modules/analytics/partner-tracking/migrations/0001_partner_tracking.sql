CREATE TABLE IF NOT EXISTS partner_channels (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, channel_id)
);

CREATE TABLE IF NOT EXISTS partner_reward_roles (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  count integer NOT NULL CHECK (count > 0),
  role_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, count)
);

CREATE TABLE IF NOT EXISTS partner_posts (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  message_id bigint NOT NULL,
  manager_id bigint NOT NULL,
  invite_code varchar(64) NOT NULL,
  partner_guild_id bigint,
  partner_name varchar(100),
  verified boolean NOT NULL DEFAULT false,
  rewarded_xp integer NOT NULL DEFAULT 0 CHECK (rewarded_xp >= 0),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  removal_reason varchar(64),
  UNIQUE (bot_id, guild_id, message_id)
);

CREATE INDEX IF NOT EXISTS partner_posts_manager_idx
  ON partner_posts (bot_id, guild_id, manager_id, recorded_at);
CREATE INDEX IF NOT EXISTS partner_posts_cooldown_idx
  ON partner_posts (bot_id, guild_id, partner_guild_id, recorded_at)
  WHERE verified AND removed_at IS NULL;

COMMENT ON TABLE partner_posts IS
  'Invite-preview metadata and manager reward record; this module never joins or inspects partner servers.';
