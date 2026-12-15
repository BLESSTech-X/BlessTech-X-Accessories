-- Ensure the live D1 database has the table used by customer sign-in throttling.
-- Stores keyed hashes only; never store raw IP addresses or email addresses.
CREATE TABLE IF NOT EXISTS customer_auth_attempts (
  ip_hash TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_auth_attempts_ip_time
  ON customer_auth_attempts(ip_hash, attempted_at);

CREATE INDEX IF NOT EXISTS idx_customer_auth_attempts_email_time
  ON customer_auth_attempts(email_hash, attempted_at);
