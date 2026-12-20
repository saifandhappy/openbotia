CREATE TABLE IF NOT EXISTS security_audit_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  findings jsonb NOT NULL,
  ran_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS security_audit_ignored_checks (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  check_id varchar(191) NOT NULL,
  reason text NOT NULL,
  ignored_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, check_id)
);

CREATE INDEX IF NOT EXISTS security_audit_results_recent_idx
  ON security_audit_results (bot_id, guild_id, ran_at DESC);

COMMENT ON TABLE security_audit_results IS
  'Point-in-time security findings for staff trend display; retain the latest 24 results.';
