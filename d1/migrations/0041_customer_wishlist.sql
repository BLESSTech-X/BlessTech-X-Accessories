-- PhoneYa2 customer wishlist.
-- Additive only: preserves existing browser wishlists and all order/checkout records.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS customer_wishlist (
  customer_id TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (customer_id, product_slug),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_wishlist_customer_created
  ON customer_wishlist(customer_id, created_at DESC);
