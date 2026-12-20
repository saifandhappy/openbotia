CREATE TABLE IF NOT EXISTS antiraid_rules (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  rule_key varchar(32) NOT NULL CHECK (rule_key IN ('mass_join', 'account_age', 'avatar', 'bots', 'mentions')),
  enabled boolean NOT NULL DEFAULT false,
  action varchar(16) CHECK (action IN ('kick', 'ban', 'timeout', 'jail')),
  threshold integer,
  window_ms integer,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (bot_id, guild_id, rule_key)
);

CREATE TABLE IF NOT EXISTS antiraid_whitelist (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  subject_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, subject_id)
);

CREATE TABLE IF NOT EXISTS antiraid_username_patterns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  pattern varchar(100) NOT NULL,
  is_regex boolean NOT NULL DEFAULT false,
  case_sensitive boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, pattern, is_regex, case_sensitive)
);

CREATE TABLE IF NOT EXISTS antiraid_raid_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  state varchar(24) NOT NULL CHECK (state IN ('activation_planned', 'active', 'ending_planned', 'ending', 'ended')),
  member_ids jsonb NOT NULL,
  safety_snapshot jsonb NOT NULL,
  reverse_actions jsonb NOT NULL DEFAULT '[]'::jsonb,
  triggered_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS antiraid_raid_events_active_idx
  ON antiraid_raid_events (bot_id, guild_id, triggered_at DESC)
  WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS antiraid_patterns_guild_idx
  ON antiraid_username_patterns (bot_id, guild_id);

COMMENT ON TABLE antiraid_raid_events IS
  'Operational raid records and pre-mutation safety snapshots; retain 90 days by default.';
