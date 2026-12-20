CREATE TABLE IF NOT EXISTS music_players (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  node_name varchar(64),
  voice_channel_id bigint,
  current_track jsonb,
  position_ms bigint NOT NULL DEFAULT 0 CHECK (position_ms >= 0),
  volume integer NOT NULL DEFAULT 100 CHECK (volume BETWEEN 0 AND 150),
  paused boolean NOT NULL DEFAULT false,
  loop_mode varchar(8) NOT NULL DEFAULT 'off' CHECK (loop_mode IN ('off', 'track', 'queue')),
  stay_connected boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);

CREATE TABLE IF NOT EXISTS music_queue (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  position bigint NOT NULL,
  track_id varchar(191) NOT NULL,
  track jsonb NOT NULL,
  added_by bigint NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, position)
);

CREATE TABLE IF NOT EXISTS music_playlists (
  id uuid PRIMARY KEY,
  owner_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  tracks jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE TABLE IF NOT EXISTS music_play_history (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  track jsonb NOT NULL,
  played_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS music_queue_read_idx
  ON music_queue (bot_id, guild_id, position);
CREATE INDEX IF NOT EXISTS music_history_retention_idx
  ON music_play_history (played_at);

COMMENT ON TABLE music_queue IS 'Durable queue source of truth used to reconstruct players after restart.';
COMMENT ON TABLE music_play_history IS 'Short-lived track metadata; older rows are swept by maintenance.';
