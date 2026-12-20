CREATE TABLE role_bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  message_id bigint NOT NULL,
  role_id bigint NOT NULL,
  binding_kind varchar(16) NOT NULL,
  trigger_key varchar(191) NOT NULL,
  component_id varchar(191),
  label varchar(80),
  emoji text,
  mode varchar(16) NOT NULL DEFAULT 'normal',
  status varchar(16) NOT NULL DEFAULT 'active',
  paused_reason varchar(500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, binding_kind, message_id, trigger_key),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (binding_kind IN ('reaction', 'button', 'menu')),
  CHECK (mode IN ('normal', 'unique', 'verify', 'drop', 'reversed')),
  CHECK (status IN ('active', 'paused'))
);

CREATE INDEX role_bindings_message_idx
  ON role_bindings (bot_id, guild_id, message_id);
CREATE INDEX role_bindings_component_idx
  ON role_bindings (bot_id, guild_id, component_id);

CREATE TABLE role_panel_gates (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  message_id bigint NOT NULL,
  required_role_ids bigint[] NOT NULL DEFAULT '{}',
  denied_role_ids bigint[] NOT NULL DEFAULT '{}',
  PRIMARY KEY (bot_id, guild_id, message_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

COMMENT ON TABLE role_bindings IS 'Durable reaction/button/menu role bindings; paused entries are never deleted at limits.';
COMMENT ON TABLE role_panel_gates IS 'Member-role conditions applied before any self-assignment.';
