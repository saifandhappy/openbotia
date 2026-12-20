CREATE TABLE IF NOT EXISTS retention_joins (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  joined_at timestamptz NOT NULL,
  source text,
  verified_at timestamptz,
  first_message_at timestamptz,
  left_at timestamptz,
  last_active_at timestamptz,
  removed_by_antiraid boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, member_id, joined_at)
);

CREATE TABLE IF NOT EXISTS retention_digest_state (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  week_start date NOT NULL,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, week_start)
);

CREATE INDEX IF NOT EXISTS retention_joins_cohort_idx
  ON retention_joins (bot_id, guild_id, joined_at);
CREATE INDEX IF NOT EXISTS retention_joins_member_idx
  ON retention_joins (bot_id, member_id);

COMMENT ON TABLE retention_joins IS
  'Join timestamps and invite source only; no message content. Erased with member data.';
