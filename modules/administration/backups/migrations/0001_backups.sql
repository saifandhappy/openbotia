CREATE TABLE IF NOT EXISTS backups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  automatic boolean NOT NULL DEFAULT false,
  locked boolean NOT NULL DEFAULT false,
  schema_version integer NOT NULL CHECK (schema_version = 1),
  checksum varchar(64) NOT NULL,
  object_key varchar(512) NOT NULL,
  byte_size integer NOT NULL CHECK (byte_size > 0),
  contains_member_roles boolean NOT NULL DEFAULT false,
  contains_bans boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);

CREATE TABLE IF NOT EXISTS backup_restore_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  backup_id uuid NOT NULL REFERENCES backups(id) ON DELETE RESTRICT,
  state varchar(24) NOT NULL CHECK (state IN (
    'planned', 'running', 'paused', 'completed', 'failed', 'rolled_back'
  )),
  selection jsonb NOT NULL,
  plan_hash varchar(64) NOT NULL,
  completed_action_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  old_to_new_ids jsonb NOT NULL DEFAULT '{}'::jsonb,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  error text
);

CREATE INDEX IF NOT EXISTS backups_guild_created_idx
  ON backups (bot_id, guild_id, automatic, created_at DESC);
CREATE INDEX IF NOT EXISTS backup_restore_jobs_active_idx
  ON backup_restore_jobs (bot_id, guild_id, state)
  WHERE state IN ('planned', 'running', 'paused', 'failed');

COMMENT ON TABLE backups IS
  'Snapshot metadata only; snapshot documents live in object storage and never include secrets or webhook tokens.';
