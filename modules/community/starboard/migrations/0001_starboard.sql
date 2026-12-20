CREATE TABLE starboards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  emoji text NOT NULL,
  threshold integer NOT NULL DEFAULT 3,
  self_star boolean NOT NULL DEFAULT false,
  keep_below_threshold boolean NOT NULL DEFAULT false,
  maximum_age_days integer NOT NULL DEFAULT 30,
  allow_bot_messages boolean NOT NULL DEFAULT false,
  locked boolean NOT NULL DEFAULT false,
  channel_is_nsfw boolean NOT NULL DEFAULT false,
  layout_script text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, channel_id, emoji),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (threshold BETWEEN 1 AND 1000),
  CHECK (maximum_age_days BETWEEN 1 AND 3650)
);

CREATE TABLE starboard_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starboard_id uuid NOT NULL REFERENCES starboards(id) ON DELETE CASCADE,
  source_channel_id bigint NOT NULL,
  source_message_id bigint NOT NULL,
  board_message_id bigint NOT NULL,
  author_id bigint NOT NULL,
  reaction_count integer NOT NULL DEFAULT 0,
  posted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (starboard_id, source_channel_id, source_message_id),
  CHECK (reaction_count >= 0)
);

COMMENT ON TABLE starboards IS 'Board configuration; retained with the server configuration.';
COMMENT ON TABLE starboard_entries IS 'Starboard message links retained until the source or board is removed.';
