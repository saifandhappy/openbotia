CREATE TABLE IF NOT EXISTS message_timers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  script text NOT NULL CHECK (char_length(script) BETWEEN 1 AND 12000),
  interval_ms bigint NOT NULL CHECK (interval_ms > 0),
  activity_required integer NOT NULL DEFAULT 0 CHECK (activity_required >= 0),
  activity_since_post integer NOT NULL DEFAULT 0 CHECK (activity_since_post >= 0),
  delete_previous boolean NOT NULL DEFAULT false,
  previous_post_id bigint,
  next_run_at timestamptz NOT NULL,
  state varchar(16) NOT NULL DEFAULT 'active'
    CHECK (state IN ('active', 'paused', 'running', 'failed')),
  failure_count integer NOT NULL DEFAULT 0,
  last_result varchar(24),
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS message_timers_due_idx
  ON message_timers (state, next_run_at, bot_id, guild_id);

CREATE TABLE IF NOT EXISTS scheduled_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  script text NOT NULL CHECK (char_length(script) BETWEEN 1 AND 12000),
  timezone varchar(64) NOT NULL DEFAULT 'UTC',
  rule jsonb,
  next_run_at timestamptz NOT NULL,
  repeat_rule boolean NOT NULL DEFAULT false,
  state varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'running', 'completed', 'missed', 'cancelled', 'failed', 'paused')),
  failure_count integer NOT NULL DEFAULT 0,
  last_result varchar(24),
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS scheduled_posts_due_idx
  ON scheduled_posts (state, next_run_at, bot_id, guild_id);

COMMENT ON TABLE message_timers IS
  'Persistent recurring message schedule and result state; retained until deleted.';
COMMENT ON TABLE scheduled_posts IS
  'Persistent one-off or calendar message schedule; completed rows retained 30 days by default.';
