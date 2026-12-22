-- Paid orders and grants. One row per checkout we start (bound to the signed-in
-- buyer before any redirect), one row per granted order keyed by
-- store + mode + provider order so webhook retries and the return route
-- converge on the same grant exactly once.
CREATE TABLE IF NOT EXISTS pay_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  product_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  pay_mode TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  provider TEXT NOT NULL DEFAULT 'waffo',
  provider_order_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pay_grants (
  store_id TEXT NOT NULL,
  pay_mode TEXT NOT NULL,
  provider_order_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  amount_usd REAL NOT NULL,
  granted_at TEXT NOT NULL,
  PRIMARY KEY (store_id, pay_mode, provider_order_id)
);

CREATE TABLE IF NOT EXISTS pay_webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  processed_at TEXT NOT NULL,
  PRIMARY KEY (provider, event_id)
);

CREATE INDEX IF NOT EXISTS idx_pay_orders_user ON pay_orders (user_id, status);

-- The buyer's current paid state, one row per user. Written by the same atomic
-- grant (pay_grants insert) that the webhook and the return route share.
CREATE TABLE IF NOT EXISTS pay_entitlements (
  user_id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL DEFAULT 'waffo',
  provider_order_id TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  current_period_end TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
