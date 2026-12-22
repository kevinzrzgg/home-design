-- Payments and metered cloud rendering (backend contract 001_init's remaining tables:
-- users/sessions are auth_users/auth_sessions from 0003, shipsite_contact_messages from 0001/0002).
-- orders/plans are written only after webhook signature verification or a verified
-- provider read; usage_counters counts cloud images per account per month.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,               -- this site's opaque order id, sent as orderMerchantExternalId
  mode TEXT NOT NULL,                -- test | live (the key the checkout charges with)
  store_id TEXT NOT NULL,            -- this site's Waffo store
  project_id TEXT NOT NULL,          -- SHIPSITE_PROJECT_ID
  tier TEXT NOT NULL,                -- pro | pro-annual | pack
  amount_usd REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  buyer_email TEXT,                  -- lowercased once known
  provider_order_id TEXT,            -- Waffo's order id
  status TEXT NOT NULL DEFAULT 'pending', -- pending | paid | refunded
  granted_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_buyer_status ON orders(buyer_email, status);
CREATE INDEX IF NOT EXISTS orders_provider ON orders(provider_order_id);

-- One row per buyer per tier. Subscriptions: current_period_end. The credit pack:
-- images_remaining, never expires.
CREATE TABLE IF NOT EXISTS plans (
  buyer_email TEXT NOT NULL,
  tier TEXT NOT NULL,                -- pro | pro-annual | pack
  status TEXT NOT NULL DEFAULT 'active', -- active | canceling | canceled
  provider_order_id TEXT,
  current_period_end INTEGER,        -- subscriptions only
  images_remaining INTEGER,          -- credit pack only
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (buyer_email, tier)
);

-- Cloud images per account per period (YYYY-MM), one row per period.
CREATE TABLE IF NOT EXISTS usage_counters (
  account_id TEXT NOT NULL,
  period TEXT NOT NULL,
  cloud_images INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, period)
);
CREATE INDEX IF NOT EXISTS usage_counters_account_period ON usage_counters(account_id, period);

-- Per-render log for the 30/hour/account rate limit.
CREATE TABLE IF NOT EXISTS cloud_renders (
  account_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cloud_renders_account_time ON cloud_renders(account_id, created_at);

-- Webhook dedupe on (mode, event id).
CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY,
  seen_at INTEGER NOT NULL
);
