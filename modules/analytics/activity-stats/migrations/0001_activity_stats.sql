CREATE TABLE IF NOT EXISTS activity_hourly (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  bucket_start timestamptz NOT NULL,
  scope varchar(8) NOT NULL CHECK (scope IN ('member', 'channel')),
  subject_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  messages bigint NOT NULL DEFAULT 0 CHECK (messages >= 0),
  voice_seconds bigint NOT NULL DEFAULT 0 CHECK (voice_seconds >= 0),
  PRIMARY KEY (bot_id, guild_id, bucket_start, scope, subject_id, channel_id)
) PARTITION BY RANGE (bucket_start);

CREATE TABLE IF NOT EXISTS activity_hourly_default
  PARTITION OF activity_hourly DEFAULT;

CREATE TABLE IF NOT EXISTS activity_daily (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  bucket_start date NOT NULL,
  scope varchar(8) NOT NULL CHECK (scope IN ('member', 'channel')),
  subject_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  messages bigint NOT NULL DEFAULT 0 CHECK (messages >= 0),
  voice_seconds bigint NOT NULL DEFAULT 0 CHECK (voice_seconds >= 0),
  PRIMARY KEY (bot_id, guild_id, bucket_start, scope, subject_id, channel_id)
);

CREATE TABLE IF NOT EXISTS activity_voice_sessions (
  id varchar(191) PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  started_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  CHECK (last_seen_at >= started_at)
);

CREATE TABLE IF NOT EXISTS activity_member_optouts (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

CREATE TABLE IF NOT EXISTS activity_growth_daily (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  day date NOT NULL,
  joins integer NOT NULL DEFAULT 0 CHECK (joins >= 0),
  leaves integer NOT NULL DEFAULT 0 CHECK (leaves >= 0),
  member_count integer CHECK (member_count >= 0),
  PRIMARY KEY (bot_id, guild_id, day)
);

CREATE INDEX IF NOT EXISTS activity_hourly_guild_time_idx
  ON activity_hourly (bot_id, guild_id, bucket_start);
CREATE INDEX IF NOT EXISTS activity_daily_member_idx
  ON activity_daily (bot_id, guild_id, scope, subject_id, bucket_start);
CREATE INDEX IF NOT EXISTS activity_voice_sessions_expiry_idx
  ON activity_voice_sessions (last_seen_at);

COMMENT ON TABLE activity_hourly IS
  'Aggregate activity only; no message content. Retained by the guild stats history entitlement.';
COMMENT ON TABLE activity_daily IS
  'Daily aggregate rollups; totals must match activity_hourly before hourly partitions are dropped.';
COMMENT ON TABLE activity_voice_sessions IS
  'Open voice sessions are closed at last_seen_at after a restart to avoid phantom time.';
