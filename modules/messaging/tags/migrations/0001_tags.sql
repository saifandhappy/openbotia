CREATE TABLE IF NOT EXISTS tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  script text NOT NULL CHECK (char_length(script) BETWEEN 1 AND 12000),
  owner_id bigint NOT NULL,
  aliases jsonb NOT NULL DEFAULT '[]'::jsonb,
  restricted_role_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  use_count bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, name)
);

CREATE INDEX IF NOT EXISTS tags_owner_idx ON tags (bot_id, guild_id, owner_id);
CREATE INDEX IF NOT EXISTS tags_name_search_idx ON tags (bot_id, guild_id, name);

COMMENT ON TABLE tags IS
  'Server/member-authored short scripts, aliases, use count, and access restrictions; retained until deleted.';
