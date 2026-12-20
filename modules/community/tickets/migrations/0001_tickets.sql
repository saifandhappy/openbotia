CREATE TABLE ticket_panels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  name varchar(64) NOT NULL,
  channel_id bigint,
  message_id bigint,
  message_script text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, name),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

CREATE TABLE ticket_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  panel_id uuid NOT NULL REFERENCES ticket_panels(id) ON DELETE CASCADE,
  name varchar(64) NOT NULL,
  staff_role_ids bigint[] NOT NULL DEFAULT '{}',
  category_id bigint,
  mode varchar(16) NOT NULL DEFAULT 'channel',
  form jsonb NOT NULL DEFAULT '[]'::jsonb,
  opening_script text NOT NULL DEFAULT '',
  naming_template varchar(100) NOT NULL DEFAULT 'ticket-{ticket.id}',
  open_limit integer NOT NULL DEFAULT 1,
  CHECK (mode IN ('channel', 'thread')),
  CHECK (jsonb_array_length(form) <= 5),
  CHECK (open_limit BETWEEN 1 AND 20),
  UNIQUE (panel_id, name)
);

CREATE TABLE tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  panel_id uuid NOT NULL REFERENCES ticket_panels(id),
  type_id uuid NOT NULL REFERENCES ticket_types(id),
  sequence integer NOT NULL,
  opener_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  state varchar(16) NOT NULL DEFAULT 'open',
  priority varchar(16) NOT NULL DEFAULT 'normal',
  claimed_by bigint,
  close_reason text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  warned_at timestamptz,
  closed_at timestamptz,
  UNIQUE (bot_id, guild_id, sequence),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE,
  CHECK (state IN ('open', 'closed', 'deleted')),
  CHECK (priority IN ('low', 'normal', 'high'))
);

CREATE INDEX tickets_open_idx ON tickets (bot_id, guild_id, state, opener_id, type_id);

CREATE TABLE ticket_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id bigint NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ticket_transcripts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  opener_id bigint NOT NULL,
  staff_role_ids bigint[] NOT NULL,
  document jsonb NOT NULL,
  object_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE TABLE ticket_blacklist (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id),
  FOREIGN KEY (bot_id, guild_id) REFERENCES guilds(bot_id, guild_id) ON DELETE CASCADE
);

COMMENT ON TABLE tickets IS 'Ticket state transitions; closed records retain until server data expiry.';
COMMENT ON TABLE ticket_transcripts IS 'Private transcripts; access must be rechecked and retention enforced.';
