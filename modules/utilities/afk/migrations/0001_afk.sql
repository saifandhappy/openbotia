CREATE TABLE IF NOT EXISTS afk_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  member_id bigint NOT NULL,
  scope_key varchar(64) NOT NULL,
  guild_id bigint,
  reason text NOT NULL CHECK (char_length(reason) <= 500),
  started_at timestamptz NOT NULL DEFAULT now(),
  expected_return_at timestamptz,
  dm_mentions boolean NOT NULL DEFAULT false,
  original_nickname varchar(32),
  state varchar(16) NOT NULL DEFAULT 'active'
    CHECK (state IN ('active', 'returned', 'expired')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, member_id, scope_key)
);

CREATE TABLE IF NOT EXISTS afk_mentions (
  id bigserial PRIMARY KEY,
  afk_status_id uuid NOT NULL REFERENCES afk_status(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  message_id bigint NOT NULL,
  member_id bigint NOT NULL,
  excerpt text NOT NULL CHECK (char_length(excerpt) <= 500),
  jump_url text NOT NULL,
  mentioned_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS afk_status_due_idx
  ON afk_status (bot_id, state, expected_return_at)
  WHERE state = 'active';
CREATE INDEX IF NOT EXISTS afk_mentions_status_idx
  ON afk_mentions (afk_status_id, mentioned_at DESC);

COMMENT ON TABLE afk_status IS
  'Active and recently ended AFK state; active rows persist across restart, terminal rows retained 30 days.';
COMMENT ON TABLE afk_mentions IS
  'Private jump-link summary while a member is AFK; purged when the AFK period ends or with user erasure.';
