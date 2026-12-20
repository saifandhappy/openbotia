CREATE TABLE IF NOT EXISTS autopfp_images (
  id uuid PRIMARY KEY,
  category varchar(64) NOT NULL,
  kind varchar(8) NOT NULL CHECK (kind IN ('pfp', 'banner')),
  object_key text NOT NULL UNIQUE,
  source text NOT NULL,
  licence_note text NOT NULL,
  safe_for_general_audience boolean NOT NULL DEFAULT false,
  hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(trim(source)) >= 3),
  CHECK (length(trim(licence_note)) >= 3)
);

CREATE TABLE IF NOT EXISTS autopfp_feeds (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  channel_id bigint NOT NULL,
  category varchar(64) NOT NULL,
  kind varchar(8) NOT NULL CHECK (kind IN ('pfp', 'banner', 'both')),
  interval_ms integer NOT NULL CHECK (interval_ms >= 100000),
  paused boolean NOT NULL DEFAULT false,
  pause_reason text,
  last_posted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, guild_id, channel_id, category)
);

CREATE TABLE IF NOT EXISTS autopfp_recent_images (
  feed_id uuid NOT NULL,
  image_id uuid NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (feed_id, image_id)
);

CREATE TABLE IF NOT EXISTS autopfp_reports (
  id uuid PRIMARY KEY,
  image_id uuid NOT NULL,
  reporter_id bigint NOT NULL,
  reason varchar(500) NOT NULL,
  reviewed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS autopfp_images_category_idx
  ON autopfp_images (category, kind, hidden);
CREATE INDEX IF NOT EXISTS autopfp_feeds_due_idx
  ON autopfp_feeds (paused, last_posted_at);

COMMENT ON TABLE autopfp_images IS
  'Rights and safety metadata. The project ships no image corpus and no scraper.';
COMMENT ON TABLE autopfp_recent_images IS
  'Bounded per-feed history used to avoid repeats; maintenance trims it.';
