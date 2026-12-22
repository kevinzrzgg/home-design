-- Payments: opaque orders bound to the buyer or guest session, the store, the
-- tier, the approved amount and the provider references; product/coupon id
-- cache; webhook dedupe. Grants are atomic on (store, mode, order).
CREATE TABLE IF NOT EXISTS pay_orders (
  id TEXT PRIMARY KEY,
  merchant_external_id TEXT NOT NULL UNIQUE,
  store_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  tier TEXT NOT NULL,
  period TEXT NOT NULL,
  amount_usd TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  provider_session_id TEXT,
  provider_order_id TEXT,
  user_id TEXT,
  guest_id TEXT,
  buyer_email TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  granted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_pay_orders_buyer ON pay_orders (user_id, guest_id, status);

CREATE TABLE IF NOT EXISTS pay_refs (
  store_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (store_id, mode, kind, key)
);

CREATE TABLE IF NOT EXISTS pay_webhook_events (
  event_id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  order_ref TEXT,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL
);
