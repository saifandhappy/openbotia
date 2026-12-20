CREATE TABLE confession_secrets (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  secret bytea NOT NULL,
  rotated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE confessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  sequence integer NOT NULL,
  category varchar(64),
  body varchar(2000) NOT NULL,
  author_key varchar(128) NOT NULL,
  author_id bigint,
  state varchar(16) NOT NULL DEFAULT 'posted',
  channel_id bigint,
  message_id bigint,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  deleted_at timestamptz,
  top_posted_at timestamptz,
  UNIQUE (bot_id, guild_id, sequence),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (state IN ('pending', 'posted', 'deleted'))
);

CREATE INDEX confessions_author_key_idx
  ON confessions (bot_id, guild_id, author_key, submitted_at DESC);
CREATE INDEX confessions_posted_idx
  ON confessions (bot_id, guild_id, state, posted_at);

CREATE TABLE confession_mutes (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  author_key varchar(128) NOT NULL,
  reason varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, author_key),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE confession_blacklist (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  word varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, word),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

COMMENT ON TABLE confession_secrets IS 'Per-server HMAC secret used to avoid storing authors by default.';
COMMENT ON TABLE confessions IS 'Anonymous records; author ids are present only while logging is enabled.';
