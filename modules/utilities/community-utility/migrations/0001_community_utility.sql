CREATE TABLE IF NOT EXISTS community_birthdays (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id bigint NOT NULL,
  birthday_month integer NOT NULL CHECK (birthday_month BETWEEN 1 AND 12),
  birthday_day integer NOT NULL CHECK (birthday_day BETWEEN 1 AND 31),
  birth_year integer,
  hidden_guild_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_birthday_servers (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  announcement_channel_id bigint,
  birthday_role_id bigint,
  timezone varchar(64) NOT NULL DEFAULT 'UTC',
  announcement_script text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);

CREATE TABLE IF NOT EXISTS community_highlights (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  user_id bigint NOT NULL,
  keyword varchar(100) NOT NULL,
  blocked_member_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, user_id, keyword)
);

CREATE INDEX IF NOT EXISTS community_highlights_lookup_idx
  ON community_highlights (bot_id, guild_id, keyword);

COMMENT ON TABLE community_birthdays IS
  'Global personal birthday month/day; optional birth year is never rendered or used to calculate age.';
COMMENT ON TABLE community_birthday_servers IS
  'Per-server birthday announcements and temporary role configuration.';
COMMENT ON TABLE community_highlights IS
  'Per-member keyword notifications and blocked authors; channel visibility is checked at dispatch time.';
