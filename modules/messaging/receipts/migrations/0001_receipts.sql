CREATE TABLE receipt_hall_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  source_message_id bigint NOT NULL,
  hall_channel_id bigint NOT NULL,
  hall_message_id bigint NOT NULL,
  posted_by bigint NOT NULL,
  generated_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX receipt_hall_posts_tenant_idx
  ON receipt_hall_posts (bot_id, guild_id, generated_at);
