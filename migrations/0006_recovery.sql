-- Abandoned-checkout recovery review (read-only by default; nothing here or in
-- the Worker sends mail on its own).
-- recovery_consent_at: set only when the buyer explicitly agreed to a recovery
--   reminder; a reminder is sent at most once per order, and only with it.
-- expired_at: written once when a pending order passes the 48h expiry window,
--   so the checkout_expired event fires exactly once per order.
-- reminded_at: written once when (and if) the one allowed reminder is sent.
ALTER TABLE orders ADD COLUMN recovery_consent_at INTEGER;
ALTER TABLE orders ADD COLUMN expired_at INTEGER;
ALTER TABLE orders ADD COLUMN reminded_at INTEGER;
CREATE INDEX IF NOT EXISTS orders_pending_created ON orders(status, created_at);
