CREATE TABLE bump_reminder_state (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  last_bumper_id bigint,
  last_bumped_at timestamptz,
  last_bump_channel_id bigint,
  pending_job_id varchar(191),
  pending_run_at timestamptz,
  generation bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (bot_id, guild_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (generation >= 0)
);

CREATE TABLE bump_counts (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  bump_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (bump_count >= 0)
);

COMMENT ON TABLE bump_reminder_state IS 'Persistent reminder source of truth, including stable replacement job id.';
COMMENT ON TABLE bump_counts IS 'Member bump totals; removed with member erasure or server retention.';
