CREATE TABLE IF NOT EXISTS economy_accounts (
  id varchar(191) PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint,
  scope_guild_id bigint GENERATED ALWAYS AS (COALESCE(guild_id, 0::bigint)) STORED,
  member_id bigint NOT NULL,
  wallet bigint NOT NULL DEFAULT 0 CHECK (wallet >= 0),
  bank bigint NOT NULL DEFAULT 0 CHECK (bank >= 0),
  frozen boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, scope_guild_id, member_id)
);

CREATE TABLE IF NOT EXISTS economy_ledger (
  id bigserial PRIMARY KEY,
  transaction_id uuid NOT NULL,
  idempotency_key varchar(191) NOT NULL,
  account_id varchar(191) NOT NULL,
  bucket varchar(8) NOT NULL CHECK (bucket IN ('wallet', 'bank')),
  amount bigint NOT NULL CHECK (amount <> 0),
  reason varchar(128) NOT NULL,
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (idempotency_key, account_id, bucket, reason)
);

CREATE INDEX IF NOT EXISTS economy_ledger_account_idx
  ON economy_ledger (account_id, id DESC);
CREATE INDEX IF NOT EXISTS economy_ledger_created_idx
  ON economy_ledger (created_at);

CREATE OR REPLACE FUNCTION economy_ledger_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'economy_ledger is append-only';
END;
$$;

DROP TRIGGER IF EXISTS economy_ledger_append_only_update ON economy_ledger;
CREATE TRIGGER economy_ledger_append_only_update
  BEFORE UPDATE OR DELETE ON economy_ledger
  FOR EACH ROW EXECUTE FUNCTION economy_ledger_append_only();

CREATE TABLE IF NOT EXISTS economy_shop_items (
  id uuid PRIMARY KEY,
  bot_id uuid NOT NULL,
  guild_id bigint NOT NULL,
  name varchar(100) NOT NULL,
  price bigint NOT NULL CHECK (price > 0),
  stock integer CHECK (stock >= 0),
  max_per_member integer NOT NULL DEFAULT 1 CHECK (max_per_member > 0),
  kind varchar(16) NOT NULL CHECK (kind IN ('cosmetic', 'consumable', 'role')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  enabled boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS economy_inventory (
  account_id varchar(191) NOT NULL,
  item_id uuid NOT NULL,
  quantity bigint NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  PRIMARY KEY (account_id, item_id)
);

CREATE TABLE IF NOT EXISTS economy_cooldowns (
  account_id varchar(191) NOT NULL,
  action varchar(32) NOT NULL,
  available_at timestamptz NOT NULL,
  claim_sequence integer NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, action)
);

CREATE TABLE IF NOT EXISTS economy_protections (
  account_id varchar(191) PRIMARY KEY,
  opted_out boolean NOT NULL DEFAULT false,
  self_excluded_until timestamptz,
  daily_loss_limit bigint CHECK (daily_loss_limit > 0),
  frozen boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS economy_fairness_seeds (
  account_id varchar(191) PRIMARY KEY,
  encrypted_server_seed bytea NOT NULL,
  server_seed_hash char(64) NOT NULL,
  client_seed text NOT NULL,
  nonce bigint NOT NULL DEFAULT 0 CHECK (nonce >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS economy_bets (
  id uuid PRIMARY KEY,
  account_id varchar(191) NOT NULL,
  game varchar(32) NOT NULL,
  stake bigint NOT NULL CHECK (stake > 0),
  result jsonb NOT NULL,
  proof jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE economy_accounts IS
  'Running balances are protected by row locks during ledger commits. All commits also append balanced entries.';
COMMENT ON TABLE economy_ledger IS
  'Append-only, whole-integer play-money ledger. Debit and credit rows sum to zero per transaction.';
COMMENT ON TABLE economy_protections IS
  'Self-protection state: opt-out, loss cap and non-shortenable self-exclusion.';
