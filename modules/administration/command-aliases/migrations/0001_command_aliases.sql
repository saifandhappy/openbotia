CREATE TABLE command_aliases (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  shortcut varchar(32) NOT NULL,
  target_path varchar(191) NOT NULL,
  preset_arguments jsonb NOT NULL DEFAULT '[]'::jsonb,
  creator_id varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, shortcut)
);
