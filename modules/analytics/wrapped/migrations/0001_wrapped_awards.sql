CREATE TABLE wrapped_recaps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL DEFAULT 0,
  period varchar(16) NOT NULL,
  recap jsonb NOT NULL,
  visibility varchar(16) NOT NULL CHECK (visibility IN ('private', 'shared')),
  generated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, member_id, period)
);

CREATE INDEX wrapped_recaps_tenant_idx
  ON wrapped_recaps (bot_id, guild_id, period);

CREATE TABLE award_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  period varchar(16) NOT NULL,
  category varchar(64) NOT NULL,
  winner_id bigint,
  score double precision NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, period, category)
);

CREATE TABLE award_nominations (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  period varchar(16) NOT NULL,
  nominee_id bigint NOT NULL,
  nominator_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, period, nominee_id, nominator_id)
);

CREATE TABLE award_votes (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  period varchar(16) NOT NULL,
  voter_id bigint NOT NULL,
  nominee_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, period, voter_id)
);
