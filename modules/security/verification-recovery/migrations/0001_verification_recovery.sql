CREATE TABLE IF NOT EXISTS verification_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  state varchar(24) NOT NULL CHECK (state IN (
    'unstarted', 'bypassed', 'start_planned', 'held', 'challenging',
    'decision_planned', 'verified', 'denied', 'expired'
  )),
  risk_score integer NOT NULL CHECK (risk_score BETWEEN 0 AND 100),
  risk_factors jsonb NOT NULL DEFAULT '[]'::jsonb,
  mode varchar(16) NOT NULL CHECK (mode IN ('off', 'button', 'captcha', 'review')),
  challenge_id varchar(191),
  attempts integer NOT NULL DEFAULT 0,
  decided_by bigint,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, member_id)
);

CREATE TABLE IF NOT EXISTS verification_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  reviewer_id bigint,
  decision varchar(16) NOT NULL CHECK (decision IN ('verified', 'denied', 'expired')),
  reason text,
  compensation jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recovery_journal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  event_kind varchar(32) NOT NULL CHECK (event_kind IN (
    'ban', 'kick', 'role_removed', 'channel_deleted', 'role_deleted'
  )),
  actor_id bigint NOT NULL,
  subject_id bigint NOT NULL,
  before_state jsonb,
  occurred_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS verification_queue_state_idx
  ON verification_queue (bot_id, guild_id, state, expires_at);
CREATE INDEX IF NOT EXISTS recovery_journal_window_idx
  ON recovery_journal (bot_id, guild_id, occurred_at DESC);

COMMENT ON TABLE recovery_journal IS
  'Event ids and structural before-images only, with no message archive; retain 30 days by default.';
