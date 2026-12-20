CREATE TYPE tenant_bot_state AS ENUM ('starting', 'online', 'suspended', 'deleting');

CREATE TABLE tenant_bots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id bigint NOT NULL UNIQUE,
  owner_id bigint NOT NULL,
  token_ciphertext bytea NOT NULL,
  token_key_version varchar(64) NOT NULL,
  token_fingerprint varchar(128) NOT NULL,
  state tenant_bot_state NOT NULL DEFAULT 'starting',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deletion_at timestamptz
);

CREATE TABLE tenant_bot_servers (
  tenant_bot_id uuid NOT NULL REFERENCES tenant_bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_bot_id, guild_id)
);

CREATE INDEX tenant_bots_owner_idx ON tenant_bots (owner_id, state);
