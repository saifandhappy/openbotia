CREATE TABLE IF NOT EXISTS social_feeds (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  provider varchar(64) NOT NULL,
  account_key varchar(191) NOT NULL,
  destination_channel_id bigint NOT NULL,
  last_item_id varchar(191),
  cursor text,
  filter jsonb NOT NULL DEFAULT '{"include":[],"exclude":[],"noReplies":false,"noReposts":false}'::jsonb,
  paused boolean NOT NULL DEFAULT false,
  pause_reason text,
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS social_delivery_ids (
  feed_id uuid NOT NULL,
  item_id varchar(191) NOT NULL,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (feed_id, item_id)
);

CREATE TABLE IF NOT EXISTS social_account_cache (
  provider varchar(64) NOT NULL,
  account_key varchar(191) NOT NULL,
  cursor text,
  metadata jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, account_key)
);

CREATE TABLE IF NOT EXISTS social_provider_quota (
  provider varchar(64) PRIMARY KEY,
  window_started_at timestamptz NOT NULL,
  used integer NOT NULL CHECK (used >= 0),
  limit_count integer NOT NULL CHECK (limit_count > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS social_feeds_due_idx
  ON social_feeds (provider, paused, last_checked_at);
CREATE INDEX IF NOT EXISTS social_delivery_retention_idx
  ON social_delivery_ids (delivered_at);

COMMENT ON TABLE social_delivery_ids IS
  'Idempotency ledger preventing duplicate feed posts across retries and restarts.';
COMMENT ON TABLE social_account_cache IS
  'Short-lived public response cache governed by adapter terms.';
