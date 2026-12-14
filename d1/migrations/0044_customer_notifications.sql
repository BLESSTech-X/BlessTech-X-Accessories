-- PhoneYa2 customer in-app notifications and order status checkpoints.
-- Existing orders are not modified; first observation seeds a checkpoint without sending a historical alert.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS customer_notifications (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  target_url TEXT NOT NULL DEFAULT '/account.html',
  dedupe_key TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  read_at TEXT,
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE,
  UNIQUE(customer_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_customer_notifications_customer_date
  ON customer_notifications(customer_id, created_at DESC);
CREATE TABLE IF NOT EXISTS customer_order_status_checkpoints (
  customer_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  last_status TEXT NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (customer_id, order_id),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);
