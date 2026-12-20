CREATE TYPE discovery_listing_state AS ENUM (
  'pending_review',
  'approved',
  'rejected',
  'hidden',
  'removed'
);

CREATE TABLE discovery_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  icon_asset_id uuid,
  short_description varchar(160) NOT NULL,
  long_description text NOT NULL,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  language varchar(16) NOT NULL,
  category varchar(64) NOT NULL,
  invite_code varchar(100) NOT NULL,
  shared_script_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  member_count bigint NOT NULL,
  state discovery_listing_state NOT NULL DEFAULT 'pending_review',
  moderation_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_bumped_at timestamptz,
  featured_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id)
);

CREATE TABLE discovery_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES discovery_listings(id) ON DELETE CASCADE,
  moderator_id bigint NOT NULL,
  action varchar(16) NOT NULL CHECK (action IN ('approve', 'reject')),
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE discovery_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES discovery_listings(id) ON DELETE CASCADE,
  reporter_id bigint NOT NULL,
  reason varchar(64) NOT NULL,
  details text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (listing_id, reporter_id)
);

CREATE TABLE discovery_bumps (
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  actor_id bigint NOT NULL,
  bumped_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, guild_id, actor_id, bumped_at)
);

CREATE TABLE discovery_daily_statistics (
  listing_id uuid NOT NULL REFERENCES discovery_listings(id) ON DELETE CASCADE,
  day date NOT NULL,
  views integer NOT NULL DEFAULT 0,
  joins integer NOT NULL DEFAULT 0,
  PRIMARY KEY (listing_id, day)
);

CREATE INDEX discovery_listing_rank_idx
  ON discovery_listings (state, last_bumped_at, updated_at);
CREATE INDEX discovery_reports_review_idx
  ON discovery_reports (listing_id, created_at);
