CREATE TABLE saved_embeds (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  name varchar(32) NOT NULL,
  script text NOT NULL,
  creator_id varchar(64) NOT NULL,
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, name)
);

CREATE TABLE posted_embed_copies (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  saved_name varchar(32) NOT NULL,
  channel_id varchar(64) NOT NULL,
  message_id varchar(64) NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (bot_id, guild_id, channel_id, message_id)
);

CREATE INDEX posted_embed_copies_saved_idx
  ON posted_embed_copies (bot_id, guild_id, saved_name);

CREATE TABLE embed_edit_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id varchar(64) NOT NULL,
  message_id varchar(64) NOT NULL,
  script text NOT NULL,
  edited_at timestamptz NOT NULL DEFAULT now()
);
