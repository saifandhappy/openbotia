CREATE TABLE IF NOT EXISTS workflow_definitions (
  id uuid NOT NULL,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  name varchar(100) NOT NULL,
  author_id bigint NOT NULL,
  author_permission_revision bigint NOT NULL,
  definition jsonb NOT NULL,
  state varchar(16) NOT NULL CHECK (state IN ('draft', 'review', 'enabled', 'paused', 'disabled', 'deleted')),
  owner_approved_dangerous_roles boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  enabled_at timestamptz,
  PRIMARY KEY (id, version)
);

CREATE TABLE IF NOT EXISTS workflow_runs (
  id varchar(191) PRIMARY KEY,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  workflow_id uuid NOT NULL,
  workflow_version integer NOT NULL,
  phase varchar(16) NOT NULL CHECK (phase IN ('queued', 'running', 'waiting', 'succeeded', 'failed', 'cancelled')),
  step_index integer NOT NULL DEFAULT 0,
  event jsonb NOT NULL,
  results jsonb NOT NULL DEFAULT '[]'::jsonb,
  wait_until timestamptz,
  workflow_marker_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (workflow_id, workflow_version) REFERENCES workflow_definitions(id, version)
);

CREATE TABLE IF NOT EXISTS workflow_values (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL DEFAULT 0,
  value_key varchar(191) NOT NULL,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id, value_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS workflow_definition_name_idx
  ON workflow_definitions (bot_id, guild_id, name, version);
CREATE INDEX IF NOT EXISTS workflow_runs_active_idx
  ON workflow_runs (bot_id, guild_id, phase, created_at DESC)
  WHERE phase IN ('queued', 'running', 'waiting');

COMMENT ON TABLE workflow_runs IS
  'Durable resumable run state and logs; workflow execution is confined to approved author permissions.';
