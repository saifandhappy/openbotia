CREATE TYPE job_status AS ENUM ('pending', 'running', 'completed', 'failed');

CREATE TABLE bots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id bigint NOT NULL UNIQUE,
  name varchar(100) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE guilds (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  prefix varchar(8) NOT NULL DEFAULT ',',
  language varchar(16) NOT NULL DEFAULT 'en',
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (bot_id, guild_id)
);

CREATE INDEX guilds_left_at_idx ON guilds (left_at);

CREATE TABLE settings (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  scope_id varchar(64) NOT NULL DEFAULT '',
  setting_key varchar(191) NOT NULL,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, scope_id, setting_key)
);

CREATE TABLE audit_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  scope_id varchar(64) NOT NULL DEFAULT '',
  setting_key varchar(191) NOT NULL,
  old_value jsonb NOT NULL,
  new_value jsonb NOT NULL,
  actor_id varchar(64) NOT NULL,
  actor_kind varchar(24) NOT NULL,
  source varchar(64) NOT NULL,
  batch_id uuid,
  undo_of uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);

CREATE INDEX audit_entries_target_idx
  ON audit_entries (bot_id, guild_id, scope_id);
CREATE INDEX audit_entries_setting_idx
  ON audit_entries (bot_id, guild_id, scope_id, setting_key);
CREATE INDEX audit_entries_created_idx ON audit_entries (created_at);

CREATE TABLE scheduled_jobs (
  id varchar(191) PRIMARY KEY,
  queue varchar(64) NOT NULL,
  type varchar(128) NOT NULL,
  payload jsonb NOT NULL,
  run_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  status job_status NOT NULL DEFAULT 'pending',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  lease_until timestamptz,
  completed_at timestamptz,
  last_error text
);

CREATE INDEX scheduled_jobs_due_idx
  ON scheduled_jobs (status, run_at, lease_until);
CREATE INDEX scheduled_jobs_queue_idx
  ON scheduled_jobs (queue, status);

CREATE TABLE module_state (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  module_id varchar(64) NOT NULL,
  enabled integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, module_id)
);
