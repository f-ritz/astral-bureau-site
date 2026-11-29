-- The Astral Bureau: temporary intake store.
-- Never share the database publicly. Google Sheets receives data ONLY via a
-- Stripe-signature-verified webhook after checkout.session.payment_status=paid.
CREATE TABLE IF NOT EXISTS intake_orders (
  id TEXT PRIMARY KEY,
  product_code TEXT NOT NULL,
  email TEXT NOT NULL,
  payload TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  stripe_session_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  paid_at TEXT,
  synced_at TEXT,
  sync_lock_until INTEGER
);
CREATE INDEX IF NOT EXISTS idx_intake_orders_session ON intake_orders(stripe_session_id);
CREATE INDEX IF NOT EXISTS idx_intake_orders_cleanup ON intake_orders(status, submitted_at);
