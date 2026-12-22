-- Pay orders and entitlements. One pay_orders row per checkout this site
-- starts: the opaque order id is the site's own, bound to the buyer account,
-- the project, the store, the tier, the period and the approved amount before
-- the visitor is redirected. Grants are written by the same atomic grant the
-- signed webhook uses, keyed by provider order id, so a webhook retry and the
-- hosted-checkout return can never double-grant.
CREATE TABLE IF NOT EXISTS pay_orders (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'waffo',
  provider_order_id TEXT,
  provider_session_id TEXT,
  project TEXT NOT NULL,
  store_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  billing_period TEXT NOT NULL,
  amount_usd REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  mode TEXT NOT NULL,
  user_id TEXT,
  buyer_email TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  granted_at TEXT,
  refund_id TEXT,
  refunded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pay_orders_user ON pay_orders (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_pay_orders_provider_order ON pay_orders (provider_order_id);

-- One row per buyer and tier: the subscription or credit pack they hold.
CREATE TABLE IF NOT EXISTS pay_entitlements (
  user_id TEXT NOT NULL,
  tier TEXT NOT NULL,
  billing_period TEXT,
  source_order_id TEXT NOT NULL,
  period_end TEXT,
  credits INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, tier)
);
