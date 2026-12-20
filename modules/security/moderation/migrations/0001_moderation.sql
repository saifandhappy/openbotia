CREATE TABLE moderation_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  case_number bigint NOT NULL,
  action varchar(32) NOT NULL,
  target_id varchar(64) NOT NULL,
  moderator_id varchar(64) NOT NULL,
  reason text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, case_number)
);

CREATE INDEX moderation_cases_target_idx
  ON moderation_cases (bot_id, guild_id, target_id, created_at DESC);

CREATE TABLE moderation_hard_bans (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  user_id varchar(64) NOT NULL,
  case_id uuid NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, user_id)
);

CREATE TABLE moderation_jail_records (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id varchar(64) NOT NULL,
  role_ids jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);
