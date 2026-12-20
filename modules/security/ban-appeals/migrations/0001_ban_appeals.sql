CREATE TABLE IF NOT EXISTS appeal_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  question_text varchar(500) NOT NULL,
  required boolean NOT NULL DEFAULT true,
  long_answer boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL,
  UNIQUE (bot_id, guild_id, sort_order)
);

CREATE TABLE IF NOT EXISTS ban_appeals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  ban_id varchar(191) NOT NULL,
  member_id bigint NOT NULL,
  state varchar(24) NOT NULL DEFAULT 'open'
    CHECK (state IN ('open', 'awaiting_user', 'decision_planned', 'accepted', 'rejected', 'withdrawn', 'text_erased')),
  answers jsonb NOT NULL,
  answer_archive jsonb,
  hard_ban boolean NOT NULL DEFAULT false,
  honeypot_incident_id uuid,
  antiraid_event_id uuid,
  decision_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ban_appeal_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appeal_id uuid NOT NULL REFERENCES ban_appeals(id) ON DELETE CASCADE,
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  author_kind varchar(16) NOT NULL CHECK (author_kind IN ('member', 'staff', 'system')),
  author_id bigint,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ban_appeal_blocks (
  bot_id uuid NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  guild_id bigint NOT NULL,
  member_id bigint NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, member_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS ban_appeals_one_open_idx
  ON ban_appeals (bot_id, guild_id, ban_id)
  WHERE state IN ('open', 'awaiting_user', 'decision_planned');
CREATE INDEX IF NOT EXISTS ban_appeals_member_idx
  ON ban_appeals (bot_id, guild_id, member_id, created_at DESC);

COMMENT ON TABLE ban_appeals IS
  'Ban appeal plain-text answers. Text erasure is reversible from restricted retention archive and decisions remain.';
