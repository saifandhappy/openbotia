CREATE TABLE IF NOT EXISTS auto_thread_channels (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  name_template varchar(500) NOT NULL DEFAULT '{message.preview}',
  auto_archive_minutes integer NOT NULL DEFAULT 1440
    CHECK (auto_archive_minutes IN (60, 1440, 4320, 10080)),
  first_message_script text,
  message_filter varchar(16) NOT NULL DEFAULT 'all'
    CHECK (message_filter IN ('all', 'media', 'links', 'text')),
  strict boolean NOT NULL DEFAULT false,
  slowmode_seconds integer NOT NULL DEFAULT 0
    CHECK (slowmode_seconds BETWEEN 0 AND 21600),
  ignored_role_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  thread_replies boolean NOT NULL DEFAULT false,
  paused_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, channel_id)
);

CREATE INDEX IF NOT EXISTS auto_thread_channels_active_idx
  ON auto_thread_channels (bot_id, guild_id, enabled)
  WHERE enabled AND paused_reason IS NULL;

COMMENT ON TABLE auto_thread_channels IS
  'Per-channel auto-thread policy; retained until disabled and removed with server data.';
