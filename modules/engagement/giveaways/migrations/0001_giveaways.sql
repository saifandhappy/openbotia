CREATE TABLE IF NOT EXISTS giveaways (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  message_id bigint,
  host_id bigint NOT NULL,
  prize text NOT NULL CHECK (char_length(prize) BETWEEN 1 AND 500),
  winner_count integer NOT NULL CHECK (winner_count BETWEEN 1 AND 50),
  requirements jsonb NOT NULL DEFAULT '{}'::jsonb,
  state varchar(16) NOT NULL DEFAULT 'running'
    CHECK (state IN ('running', 'claiming', 'ended', 'cancelled', 'failed')),
  ends_at timestamptz NOT NULL,
  claim_window_ms bigint,
  claim_retries integer NOT NULL DEFAULT 0,
  draw_evidence jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);

CREATE INDEX IF NOT EXISTS giveaways_due_idx
  ON giveaways (bot_id, guild_id, state, ends_at)
  WHERE state IN ('running', 'claiming');

CREATE TABLE IF NOT EXISTS giveaway_entries (
  giveaway_id uuid NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  weight integer NOT NULL DEFAULT 1 CHECK (weight BETWEEN 1 AND 100),
  entered_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY (giveaway_id, member_id)
);

CREATE TABLE IF NOT EXISTS giveaway_winners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  giveaway_id uuid NOT NULL REFERENCES giveaways(id) ON DELETE CASCADE,
  member_id bigint NOT NULL,
  draw_round integer NOT NULL DEFAULT 1,
  state varchar(16) NOT NULL DEFAULT 'selected'
    CHECK (state IN ('selected', 'claimed', 'expired', 'rerolled')),
  claim_deadline timestamptz,
  selected_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  UNIQUE (giveaway_id, member_id)
);

CREATE TABLE IF NOT EXISTS giveaway_presets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  configuration jsonb NOT NULL,
  created_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, name)
);

COMMENT ON TABLE giveaways IS
  'Giveaway state and fair-draw evidence; ended rows retained 30 days by default.';
COMMENT ON TABLE giveaway_entries IS
  'Active giveaway entries; cascade with the giveaway and include no message content.';
COMMENT ON TABLE giveaway_winners IS
  'Selected, claimed, expired, and rerolled giveaway winners; retained with the giveaway.';
COMMENT ON TABLE giveaway_presets IS
  'Reusable server giveaway appearance and requirements; retained until deleted.';
