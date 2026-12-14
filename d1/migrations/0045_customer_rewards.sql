-- PhoneYa2 customer rewards ledger foundation.
-- No points are issued until a published earning/redemption policy is activated.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS customer_reward_ledger (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK (entry_type IN ('earn','redeem','adjustment','expire')),
  points INTEGER NOT NULL CHECK (points <> 0),
  reference_type TEXT NOT NULL DEFAULT '',
  reference_id TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_customer_reward_ledger_customer_date
  ON customer_reward_ledger(customer_id, created_at DESC);
