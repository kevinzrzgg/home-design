-- Reconcile pay_orders / pay_entitlements to the shape backend/payments.mjs uses.
-- Earlier runs left three different shapes on the preview and production databases
-- (no guest_token, tier/billing_period instead of tier_id/period, missing indexes),
-- which made every checkout INSERT fail with "no column named guest_token".
-- Both databases held zero rows when this migration was written, so the tables are
-- rebuilt in the canonical shape; 0004 Pay the same DDL for fresh databases.
DROP TABLE IF EXISTS pay_entitlements;
DROP TABLE IF EXISTS pay_orders;

CREATE TABLE pay_orders (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  user_id TEXT,
  guest_token TEXT,
  tier_id TEXT NOT NULL,
  period TEXT NOT NULL,
  amount_usd TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  store_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'waffo',
  session_id TEXT,
  provider_order_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS idx_pay_orders_provider_order ON pay_orders (provider_order_id);
CREATE INDEX IF NOT EXISTS idx_pay_orders_user ON pay_orders (user_id);

-- One row per settled order; UNIQUE (source_order_id) makes the grant idempotent.
CREATE TABLE pay_entitlements (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  user_id TEXT,
  email TEXT,
  tier_id TEXT NOT NULL,
  period TEXT,
  source_order_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'waffo',
  provider_order_id TEXT,
  provider_subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  expires_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pay_entitlements_order ON pay_entitlements (source_order_id);
CREATE INDEX IF NOT EXISTS idx_pay_entitlements_user ON pay_entitlements (user_id);
CREATE INDEX IF NOT EXISTS idx_pay_entitlements_email ON pay_entitlements (email);
