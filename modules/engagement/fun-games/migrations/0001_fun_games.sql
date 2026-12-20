CREATE TABLE IF NOT EXISTS fun_game_sessions (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  kind varchar(32) NOT NULL,
  state jsonb NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('waiting', 'active', 'finished')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS fun_interaction_counts (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  actor_id bigint NOT NULL,
  target_id bigint NOT NULL,
  action varchar(32) NOT NULL,
  count bigint NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (bot_id, guild_id, actor_id, target_id, action)
);

CREATE TABLE IF NOT EXISTS fun_interaction_privacy (
  member_id bigint PRIMARY KEY,
  privacy varchar(12) NOT NULL CHECK (privacy IN ('public', 'private', 'anonymous')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fun_interaction_blocks (
  member_id bigint NOT NULL,
  blocked_member_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, blocked_member_id),
  CHECK (member_id <> blocked_member_id)
);

CREATE TABLE IF NOT EXISTS fun_family_links (
  parent_id bigint NOT NULL,
  child_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (parent_id, child_id),
  CHECK (parent_id <> child_id)
);

CREATE TABLE IF NOT EXISTS fun_partners (
  member_id bigint PRIMARY KEY,
  partner_id bigint NOT NULL UNIQUE,
  linked_at timestamptz NOT NULL DEFAULT now(),
  CHECK (member_id <> partner_id)
);

CREATE TABLE IF NOT EXISTS fun_proposals (
  id uuid PRIMARY KEY,
  kind varchar(12) NOT NULL CHECK (kind IN ('marriage', 'adoption')),
  proposer_id bigint NOT NULL,
  target_id bigint NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS fun_game_active_channel_idx
  ON fun_game_sessions (guild_id, channel_id, expires_at)
  WHERE status IN ('waiting', 'active');
CREATE UNIQUE INDEX IF NOT EXISTS fun_game_one_active_per_channel_idx
  ON fun_game_sessions (bot_id, guild_id, channel_id)
  WHERE status IN ('waiting', 'active');

COMMENT ON TABLE fun_game_sessions IS 'Ephemeral active game state with durable recovery after a restart.';
COMMENT ON TABLE fun_interaction_counts IS 'Ordered-pair counts only; no message content.';
COMMENT ON TABLE fun_family_links IS 'Global pretend relationship data controlled and erasable by members.';
