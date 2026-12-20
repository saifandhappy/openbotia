CREATE TABLE vanity_rules (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  pattern varchar(100),
  strict_matching boolean NOT NULL DEFAULT false,
  offline_grace_hours integer NOT NULL DEFAULT 12,
  vanity_role_ids bigint[] NOT NULL DEFAULT '{}',
  vanity_channel_id bigint,
  vanity_message text NOT NULL DEFAULT '',
  tag_role_ids bigint[] NOT NULL DEFAULT '{}',
  tag_channel_id bigint,
  tag_message text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (offline_grace_hours BETWEEN 0 AND 720)
);

CREATE TABLE vanity_reward_members (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  vanity_matched boolean NOT NULL DEFAULT false,
  tag_matched boolean NOT NULL DEFAULT false,
  matched_at timestamptz,
  offline_at timestamptz,
  remove_after timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE vanity_thank_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  kind varchar(16) NOT NULL,
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (kind IN ('vanity', 'tag'))
);

CREATE INDEX vanity_thanks_recent_idx
  ON vanity_thank_messages (bot_id, guild_id, member_id, sent_at DESC);

COMMENT ON TABLE vanity_reward_members IS 'Only match booleans are retained; custom status text is never stored.';
COMMENT ON TABLE vanity_thank_messages IS 'Transient one-hour rate-limit history for thank-you messages.';
