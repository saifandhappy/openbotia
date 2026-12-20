CREATE TABLE IF NOT EXISTS honeypot_channels (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  warning_script text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, channel_id)
);

CREATE TABLE IF NOT EXISTS honeypot_exemptions (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  subject_id bigint NOT NULL,
  subject_kind varchar(16) NOT NULL CHECK (subject_kind IN ('member', 'role')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, subject_kind, subject_id)
);

CREATE TABLE IF NOT EXISTS honeypot_incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  message_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  author_id bigint NOT NULL,
  message_content text NOT NULL,
  attachment_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  signature varchar(16) NOT NULL,
  action varchar(16),
  state varchar(16) NOT NULL DEFAULT 'observed'
    CHECK (state IN ('observed', 'planned', 'confirmed', 'applied', 'failed', 'rolled_back')),
  hierarchy_blocked boolean NOT NULL DEFAULT false,
  compensation jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS honeypot_incidents_user_time_idx
  ON honeypot_incidents (bot_id, guild_id, author_id, created_at DESC);
CREATE INDEX IF NOT EXISTS honeypot_incidents_signature_idx
  ON honeypot_incidents (bot_id, guild_id, signature, created_at DESC);

COMMENT ON TABLE honeypot_incidents IS
  'Caught message content and reversible action compensation; delete after 90 days by default.';
