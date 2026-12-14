-- PhoneYa2 customer recently viewed products.
-- Additive only; preserves existing customer identity, wishlist and order data.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS customer_recently_viewed (
  customer_id TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  last_viewed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  view_count INTEGER NOT NULL DEFAULT 1 CHECK (view_count > 0),
  PRIMARY KEY (customer_id, product_slug),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_recently_viewed_customer_date
  ON customer_recently_viewed(customer_id, last_viewed_at DESC);
