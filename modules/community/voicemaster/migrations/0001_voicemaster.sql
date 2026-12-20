CREATE TABLE voicemaster_hubs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  voice_channel_id bigint NOT NULL,
  category_id bigint,
  name varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, voice_channel_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE voicemaster_channels (
  channel_id bigint NOT NULL,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  hub_id uuid NOT NULL REFERENCES voicemaster_hubs(id) ON DELETE CASCADE,
  owner_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  user_limit integer,
  bitrate_kbps integer,
  locked boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  empty_since timestamptz,
  PRIMARY KEY (bot_id, guild_id, channel_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (user_limit IS NULL OR user_limit BETWEEN 0 AND 99),
  CHECK (bitrate_kbps IS NULL OR bitrate_kbps > 0)
);

CREATE TABLE voicemaster_member_preferences (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  name varchar(100),
  user_limit integer,
  bitrate_kbps integer,
  locked boolean,
  hidden boolean,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

COMMENT ON TABLE voicemaster_channels IS 'Live temporary channels, reconciled on worker startup.';
COMMENT ON TABLE voicemaster_member_preferences IS 'Optional remembered owner controls.';
