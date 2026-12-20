CREATE TABLE IF NOT EXISTS antinuke_module_policies (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  module_key varchar(64) NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  threshold integer NOT NULL CHECK (threshold BETWEEN 1 AND 100),
  window_ms integer NOT NULL CHECK (window_ms BETWEEN 10000 AND 3600000),
  punishment varchar(16) NOT NULL CHECK (punishment IN ('ban', 'kick', 'strip')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, module_key)
);

CREATE TABLE IF NOT EXISTS antinuke_trusted_members (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

CREATE TABLE IF NOT EXISTS antinuke_whitelist (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  subject_id bigint NOT NULL,
  subject_kind varchar(16) NOT NULL CHECK (subject_kind IN ('member', 'bot')),
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, subject_kind, subject_id)
);

CREATE TABLE IF NOT EXISTS antinuke_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  actor_id bigint NOT NULL,
  module_key varchar(64) NOT NULL,
  event_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  punishment varchar(16) NOT NULL,
  reversible boolean NOT NULL DEFAULT true,
  rollback jsonb NOT NULL,
  confirmation_token_hash varchar(64),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS antinuke_panic_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  snapshot jsonb NOT NULL,
  reason text NOT NULL,
  activated_by bigint,
  state varchar(24) NOT NULL DEFAULT 'inactive'
    CHECK (state IN ('inactive', 'activation_planned', 'active', 'restore_planned', 'restoring')),
  created_at timestamptz NOT NULL DEFAULT now(),
  restored_at timestamptz
);

CREATE INDEX IF NOT EXISTS antinuke_incidents_guild_time_idx
  ON antinuke_incidents (bot_id, guild_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS antinuke_panic_active_idx
  ON antinuke_panic_snapshots (bot_id, guild_id, state)
  WHERE state <> 'inactive';

COMMENT ON TABLE antinuke_incidents IS
  'Append-only antinuke decisions and reversible compensation references; retain 90 days by default.';
