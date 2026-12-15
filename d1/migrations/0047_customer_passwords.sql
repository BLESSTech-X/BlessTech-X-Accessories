-- PhoneYa2 password-based customer sign-in.
-- Existing customer identity, orders, sessions and account features remain intact.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customer_password_credentials (
  customer_id TEXT PRIMARY KEY,
  password_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_customer_accounts_phone
  ON customer_accounts(phone);
