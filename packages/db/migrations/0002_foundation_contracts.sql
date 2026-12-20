CREATE TABLE fake_permission_grants (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  role_id bigint NOT NULL,
  permission_key varchar(64) NOT NULL,
  granted_by varchar(64) NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, role_id, permission_key)
);

CREATE INDEX fake_permission_grants_roles_idx
  ON fake_permission_grants (bot_id, guild_id, role_id);

CREATE TABLE entitlement_grants (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  subject_kind varchar(16) NOT NULL,
  subject_id varchar(64) NOT NULL,
  tier_id varchar(64) NOT NULL,
  source varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  PRIMARY KEY (bot_id, subject_kind, subject_id)
);

CREATE INDEX entitlement_grants_expiry_idx ON entitlement_grants (expires_at);
