CREATE TABLE utility_reminders (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint,
  channel_id varchar(64),
  owner_id varchar(64) NOT NULL,
  text varchar(1000) NOT NULL,
  run_at timestamptz NOT NULL,
  repeat_ms bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX utility_reminders_owner_idx
  ON utility_reminders (bot_id, owner_id, completed_at, run_at);

CREATE TABLE utility_timezones (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  user_id varchar(64) NOT NULL,
  timezone varchar(64) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE utility_watched_threads (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  thread_id varchar(64) NOT NULL,
  creator_id varchar(64) NOT NULL,
  watched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, thread_id)
);
