-- PhoneYa2 customer identity foundation.
-- Additive only: existing orders, device recognition, and order recovery remain unchanged.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS customer_accounts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','disabled')),
  email_verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_accounts_created
  ON customer_accounts(created_at DESC);

-- Raw magic-link tokens are never stored. Each token is single-use and expires quickly.
CREATE TABLE IF NOT EXISTS customer_auth_tokens (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_customer_auth_tokens_email
  ON customer_auth_tokens(email COLLATE NOCASE, expires_at);
CREATE INDEX IF NOT EXISTS idx_customer_auth_tokens_expiry
  ON customer_auth_tokens(expires_at);

-- Customer sessions are independent from administrator, agent, and partner sessions.
-- Only SHA-256 token hashes are persisted; the bearer token is an HttpOnly cookie.
CREATE TABLE IF NOT EXISTS customer_sessions (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (customer_id) REFERENCES customer_accounts(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_customer_sessions_customer
  ON customer_sessions(customer_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_customer_sessions_expiry
  ON customer_sessions(expires_at);

-- Store only keyed hashes for abuse controls; never persist raw IP addresses or email values here.
CREATE TABLE IF NOT EXISTS customer_auth_attempts (
  ip_hash TEXT NOT NULL,
  email_hash TEXT NOT NULL,
  attempted_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_auth_attempts_ip_time
  ON customer_auth_attempts(ip_hash, attempted_at);
CREATE INDEX IF NOT EXISTS idx_customer_auth_attempts_email_time
  ON customer_auth_attempts(email_hash, attempted_at);
