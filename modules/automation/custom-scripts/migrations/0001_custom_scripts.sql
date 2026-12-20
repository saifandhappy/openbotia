CREATE TABLE custom_scripts (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  name varchar(32) NOT NULL,
  source text NOT NULL,
  creator_id bigint NOT NULL,
  editor_id bigint NOT NULL,
  revision integer NOT NULL DEFAULT 1,
  allow_privileged_mentions boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, name),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (name ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  CHECK (length(source) <= 12000),
  CHECK (revision > 0)
);

CREATE TABLE custom_script_usage (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  script_name varchar(32) NOT NULL,
  owner_type varchar(32) NOT NULL,
  owner_id varchar(191) NOT NULL,
  PRIMARY KEY (bot_id, guild_id, script_name, owner_type, owner_id),
  FOREIGN KEY (bot_id, guild_id, script_name)
    REFERENCES custom_scripts(bot_id, guild_id, name) ON DELETE CASCADE,
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

COMMENT ON TABLE custom_scripts IS 'Saved server scripts retained until explicitly removed.';
COMMENT ON TABLE custom_script_usage IS 'Reverse index of features that include a custom script.';
