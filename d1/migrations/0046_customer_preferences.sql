-- PhoneYa2 customer communication and personalisation preferences.
-- Essential order, security and account messages are not controlled by marketing opt-ins.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS customer_preferences (
  customer_id TEXT PRIMARY KEY,
  promotional_email_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (promotional_email_opt_in IN (0,1)),
  personalised_recommendations INTEGER NOT NULL DEFAULT 1 CHECK (personalised_recommendations IN (0,1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);
