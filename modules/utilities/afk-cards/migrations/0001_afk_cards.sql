CREATE TABLE afk_card_settings (
  bot_id uuid NOT NULL,
  user_id bigint NOT NULL,
  banner_asset_id uuid,
  theme varchar(64) NOT NULL DEFAULT 'default',
  show_listening boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (bot_id, user_id)
);
