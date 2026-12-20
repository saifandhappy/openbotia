CREATE TABLE assistant_proposals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  actor_id bigint NOT NULL,
  summary text NOT NULL,
  proposal jsonb NOT NULL,
  state varchar(16) NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'confirmed', 'rejected', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX assistant_proposals_tenant_idx
  ON assistant_proposals (bot_id, guild_id, state, expires_at);
