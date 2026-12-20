CREATE TABLE IF NOT EXISTS image_job_durable_state (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  requested_by bigint NOT NULL,
  operation varchar(32) NOT NULL,
  queue_job_id varchar(191) NOT NULL UNIQUE,
  status varchar(16) NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  failure_code varchar(64),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS image_job_guild_status_idx
  ON image_job_durable_state (bot_id, guild_id, status, created_at);

COMMENT ON TABLE image_job_durable_state IS
  'Operational metadata only. It never stores source or output media and is deleted after a short retention window.';
