CREATE TABLE IF NOT EXISTS managed_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  short_id varchar(20) NOT NULL,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  discord_webhook_id bigint NOT NULL,
  token_ciphertext bytea NOT NULL,
  token_iv bytea NOT NULL,
  token_tag bytea NOT NULL,
  encryption_key_id varchar(64) NOT NULL,
  default_name varchar(80) NOT NULL,
  default_avatar_url text,
  creator_id bigint NOT NULL,
  lock_role_id bigint,
  purpose_group varchar(64),
  state varchar(16) NOT NULL DEFAULT 'active'
    CHECK (state IN ('active', 'missing', 'deleting', 'deleted')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (bot_id, guild_id, short_id),
  UNIQUE (bot_id, guild_id, discord_webhook_id),
  UNIQUE (bot_id, guild_id, channel_id, purpose_group)
);

CREATE TABLE IF NOT EXISTS managed_webhook_messages (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  message_id bigint NOT NULL,
  webhook_id uuid NOT NULL REFERENCES managed_webhooks(id) ON DELETE CASCADE,
  sent_by bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, channel_id, message_id)
);

CREATE INDEX IF NOT EXISTS managed_webhooks_channel_idx
  ON managed_webhooks (bot_id, guild_id, channel_id, state);

COMMENT ON TABLE managed_webhooks IS
  'Managed Discord webhook identity with AES-GCM-encrypted token; plaintext tokens must never be persisted or returned.';
COMMENT ON TABLE managed_webhook_messages IS
  'Index of managed webhook messages for edit/delete; retain while the webhook record exists.';
