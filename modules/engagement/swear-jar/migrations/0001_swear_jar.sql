CREATE TABLE IF NOT EXISTS swear_jar_words (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  normalized_word varchar(64) NOT NULL,
  display_word varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, normalized_word)
);

CREATE TABLE IF NOT EXISTS swear_jar_counts (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  normalized_word varchar(64) NOT NULL,
  count bigint NOT NULL DEFAULT 0 CHECK (count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id, normalized_word)
);

CREATE TABLE IF NOT EXISTS swear_jar_optouts (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

CREATE TABLE IF NOT EXISTS swear_jar_milestones (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  count bigint NOT NULL CHECK (count > 0),
  script text NOT NULL,
  delivered_count bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (bot_id, guild_id, count)
);

CREATE INDEX IF NOT EXISTS swear_jar_leaderboard_idx
  ON swear_jar_counts (bot_id, guild_id, count DESC);

COMMENT ON TABLE swear_jar_counts IS
  'Aggregate per-word counts only. Message bodies are never persisted by this feature.';
