CREATE TABLE ai_privacy_choices (
  bot_id uuid NOT NULL,
  user_id bigint NOT NULL,
  opted_out boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, user_id)
);

CREATE TABLE ai_feature_controls (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  feature varchar(64) NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  disclosure_accepted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, feature)
);

CREATE TABLE ai_daily_usage (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  user_id bigint NOT NULL DEFAULT 0,
  feature varchar(64) NOT NULL,
  resource_id varchar(128) NOT NULL DEFAULT '',
  day date NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  cache_read_tokens bigint NOT NULL DEFAULT 0,
  cache_write_tokens bigint NOT NULL DEFAULT 0,
  cost_micros bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, user_id, feature, resource_id, day)
);

CREATE INDEX ai_daily_usage_tenant_idx
  ON ai_daily_usage (bot_id, guild_id, day);

CREATE TABLE ai_instance_daily_spend (
  day date PRIMARY KEY,
  requests integer NOT NULL DEFAULT 0,
  cost_micros bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
