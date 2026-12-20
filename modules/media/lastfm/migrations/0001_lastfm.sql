CREATE TABLE IF NOT EXISTS lastfm_accounts (
  member_id bigint PRIMARY KEY,
  username varchar(64) NOT NULL UNIQUE,
  privacy varchar(12) NOT NULL DEFAULT 'server' CHECK (privacy IN ('public', 'server', 'private')),
  encrypted_session_key bytea,
  linked_at timestamptz NOT NULL DEFAULT now(),
  refreshed_at timestamptz,
  crown_banned_guilds bigint[] NOT NULL DEFAULT ARRAY[]::bigint[]
);

CREATE TABLE IF NOT EXISTS lastfm_artist_index (
  member_id bigint NOT NULL,
  artist_key varchar(191) NOT NULL,
  artist varchar(255) NOT NULL,
  plays bigint NOT NULL CHECK (plays >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, artist_key)
);

CREATE TABLE IF NOT EXISTS lastfm_crowns (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  artist_key varchar(191) NOT NULL,
  member_id bigint NOT NULL,
  plays bigint NOT NULL CHECK (plays >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, artist_key)
);

CREATE TABLE IF NOT EXISTS lastfm_preferences (
  member_id bigint PRIMARY KEY,
  now_playing_script text,
  reactions text[] NOT NULL DEFAULT ARRAY[]::text[],
  trigger_word varchar(64),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lastfm_artist_refresh_idx
  ON lastfm_artist_index (updated_at);

COMMENT ON TABLE lastfm_accounts IS
  'Official API links. Session keys are encrypted at rest and never exported.';
COMMENT ON TABLE lastfm_artist_index IS
  'Bounded per-member artist counts. Deleted as part of account unlink or erasure.';
