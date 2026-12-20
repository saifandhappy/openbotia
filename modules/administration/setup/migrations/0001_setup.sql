CREATE TABLE setup_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  actor_id bigint NOT NULL,
  preset varchar(24) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'pending',
  planned_settings jsonb NOT NULL DEFAULT '[]'::jsonb,
  planned_resources jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  applied_at timestamptz,
  undone_at timestamptz,
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (preset IN ('community', 'gaming', 'support', 'minimal', 'moderation')),
  CHECK (status IN ('pending', 'applied', 'failed', 'undone'))
);

CREATE TABLE setup_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setup_run_id uuid NOT NULL REFERENCES setup_runs(id) ON DELETE CASCADE,
  logical_key varchar(64) NOT NULL,
  resource_kind varchar(24) NOT NULL,
  discord_id bigint NOT NULL,
  created_by_setup boolean NOT NULL,
  initial_fingerprint varchar(128) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (setup_run_id, logical_key),
  CHECK (resource_kind IN ('role', 'channel', 'category'))
);

CREATE INDEX setup_runs_latest_idx
  ON setup_runs (bot_id, guild_id, created_at DESC);

COMMENT ON TABLE setup_runs IS 'Auditable two-phase setup plans; no Discord writes occur before applied_at.';
COMMENT ON TABLE setup_resources IS 'Only resources marked created_by_setup are eligible for guarded undo.';
