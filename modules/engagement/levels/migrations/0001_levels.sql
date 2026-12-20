CREATE TABLE member_xp (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  text_xp bigint NOT NULL DEFAULT 0,
  voice_xp bigint NOT NULL DEFAULT 0,
  last_message_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (text_xp >= 0),
  CHECK (voice_xp >= 0)
);

CREATE TABLE level_rewards (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  level integer NOT NULL,
  role_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, level, role_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (level > 0)
);

CREATE INDEX level_rewards_level_idx ON level_rewards (bot_id, guild_id, level);

CREATE TABLE level_modifiers (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  subject_type varchar(16) NOT NULL,
  subject_id bigint NOT NULL,
  factor numeric(6,3) NOT NULL,
  PRIMARY KEY (bot_id, guild_id, subject_type, subject_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (subject_type IN ('channel', 'role')),
  CHECK (factor > 0 AND factor <= 5)
);

CREATE TABLE level_ignores (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  subject_type varchar(16) NOT NULL,
  subject_id bigint NOT NULL,
  PRIMARY KEY (bot_id, guild_id, subject_type, subject_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (subject_type IN ('channel', 'member', 'role'))
);

COMMENT ON TABLE member_xp IS 'Member activity totals; erased with member data requests.';
COMMENT ON TABLE level_rewards IS 'Server level-reward bindings; retained with configuration.';
