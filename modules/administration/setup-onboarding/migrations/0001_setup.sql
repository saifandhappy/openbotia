CREATE TABLE setup_runs (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  state jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX setup_runs_latest_idx
  ON setup_runs (bot_id, guild_id, updated_at DESC);

CREATE TABLE setup_personal_prefixes (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id varchar(64) NOT NULL,
  prefix varchar(5) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, user_id)
);
