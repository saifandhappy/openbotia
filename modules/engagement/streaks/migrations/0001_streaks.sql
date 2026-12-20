CREATE TABLE IF NOT EXISTS streak_members (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  current_streak integer NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak integer NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  last_counted_day date,
  recoverable_days integer NOT NULL DEFAULT 0 CHECK (recoverable_days >= 0),
  recoverable_missed_day date,
  restore_expires_at timestamptz,
  restores_month char(7) NOT NULL,
  restores_used integer NOT NULL DEFAULT 0 CHECK (restores_used >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

CREATE TABLE IF NOT EXISTS streak_milestones (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  days integer NOT NULL CHECK (days > 0),
  role_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, days)
);

CREATE TABLE IF NOT EXISTS streak_rollovers (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  local_day date NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now(),
  outage_forgiven boolean NOT NULL DEFAULT false,
  PRIMARY KEY (bot_id, guild_id, local_day)
);

CREATE INDEX IF NOT EXISTS streak_members_leaderboard_idx
  ON streak_members (bot_id, guild_id, current_streak DESC, member_id);

COMMENT ON TABLE streak_members IS
  'Per-member daily streak state. Removed on server deletion or member erasure.';
COMMENT ON TABLE streak_rollovers IS
  'Idempotency record for one timezone-aware rollover per guild day.';
