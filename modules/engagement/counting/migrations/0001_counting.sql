CREATE TABLE IF NOT EXISTS counting_channels (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  mode varchar(16) NOT NULL DEFAULT 'strict' CHECK (mode IN ('strict', 'relaxed')),
  current_count bigint NOT NULL DEFAULT 0,
  last_counter_id bigint,
  last_message_id bigint,
  record_count bigint NOT NULL DEFAULT 0,
  saves_per_day integer NOT NULL DEFAULT 0 CHECK (saves_per_day BETWEEN 0 AND 100),
  saves_remaining integer NOT NULL DEFAULT 0 CHECK (saves_remaining >= 0),
  refill_day date,
  allow_expressions boolean NOT NULL DEFAULT false,
  non_number_action varchar(16) NOT NULL DEFAULT 'delete'
    CHECK (non_number_action IN ('delete', 'ignore')),
  fail_role_id bigint,
  fail_role_seconds integer NOT NULL DEFAULT 86400,
  milestone_roles jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id)
);

CREATE TABLE IF NOT EXISTS counting_member_stats (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  correct_count bigint NOT NULL DEFAULT 0,
  mistake_count bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

COMMENT ON TABLE counting_channels IS
  'One atomic counting game per server; retained until disabled and removed with server data.';
COMMENT ON TABLE counting_member_stats IS
  'Aggregate gameplay counters; no message content, retained with counting configuration.';
