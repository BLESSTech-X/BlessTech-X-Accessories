-- PhoneYa2 Agent Network: two-level commission-funded referral rewards and separate withdrawals.
-- Additive only. Existing commission and historical recruitment records remain untouched.

CREATE TABLE IF NOT EXISTS agent_network_relationships (
 id TEXT PRIMARY KEY,
 parent_agent_id TEXT NOT NULL,
 child_agent_id TEXT NOT NULL UNIQUE,
 referral_code TEXT NOT NULL DEFAULT '',
 source TEXT NOT NULL DEFAULT 'signup' CHECK(source IN ('signup','legacy','admin')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(parent_agent_id,child_agent_id),
 CHECK(parent_agent_id<>child_agent_id),
 FOREIGN KEY(parent_agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT,
 FOREIGN KEY(child_agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_network_parent ON agent_network_relationships(parent_agent_id,created_at);
CREATE INDEX IF NOT EXISTS idx_agent_network_child ON agent_network_relationships(child_agent_id);

-- Preserve valid, non-void historical referral relationships as the starting network tree.
INSERT OR IGNORE INTO agent_network_relationships
 (id,parent_agent_id,child_agent_id,source,created_at)
SELECT 'legacy-network-'||r.id,r.referrer_agent_id,r.recruited_agent_id,'legacy',r.created_at
FROM agent_referrals r
JOIN agent_accounts parent ON parent.agent_id=r.referrer_agent_id
JOIN agent_accounts child ON child.agent_id=r.recruited_agent_id
WHERE r.status<>'void' AND r.referrer_agent_id<>r.recruited_agent_id;

CREATE TABLE IF NOT EXISTS agent_network_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
 level1_rate_bps INTEGER NOT NULL DEFAULT 300 CHECK(level1_rate_bps BETWEEN 0 AND 10000),
 level2_rate_bps INTEGER NOT NULL DEFAULT 300 CHECK(level2_rate_bps BETWEEN 0 AND 10000),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_by TEXT NOT NULL DEFAULT '',
 CHECK(level1_rate_bps+level2_rate_bps<=10000)
);
INSERT OR IGNORE INTO agent_network_settings(id,enabled,level1_rate_bps,level2_rate_bps)
VALUES(1,1,300,300);

CREATE TABLE IF NOT EXISTS agent_network_settings_audit (
 id TEXT PRIMARY KEY,
 actor TEXT NOT NULL DEFAULT '',
 old_enabled INTEGER NOT NULL,
 new_enabled INTEGER NOT NULL,
 old_level1_rate_bps INTEGER NOT NULL,
 new_level1_rate_bps INTEGER NOT NULL,
 old_level2_rate_bps INTEGER NOT NULL,
 new_level2_rate_bps INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_agent_network_settings_audit_created
 ON agent_network_settings_audit(created_at DESC);

-- A reward is one credit to a upline agent and an equal deduction from the earning
-- agent's approved commission. The unique source/level pair makes approval idempotent.
CREATE TABLE IF NOT EXISTS agent_network_reward_ledger (
 id TEXT PRIMARY KEY,
 source_type TEXT NOT NULL DEFAULT 'order_commission' CHECK(source_type IN ('order_commission','assisted_sale')),
 source_commission_id TEXT,
 source_sale_id TEXT,
 earning_agent_id TEXT NOT NULL,
 recipient_agent_id TEXT NOT NULL,
 level INTEGER NOT NULL CHECK(level IN (1,2)),
 rate_bps INTEGER NOT NULL CHECK(rate_bps BETWEEN 0 AND 10000),
 base_commission_minor INTEGER NOT NULL CHECK(base_commission_minor>=0),
 reward_minor INTEGER NOT NULL CHECK(reward_minor>=0),
 status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','reversed')),
 reversal_reason TEXT NOT NULL DEFAULT '',
 reversed_at TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(source_commission_id,level),
 UNIQUE(source_sale_id,level),
 CHECK((source_type='order_commission' AND source_commission_id IS NOT NULL AND source_sale_id IS NULL) OR (source_type='assisted_sale' AND source_sale_id IS NOT NULL AND source_commission_id IS NULL)),
 CHECK(earning_agent_id<>recipient_agent_id),
 FOREIGN KEY(source_commission_id) REFERENCES agent_commission_ledger(id) ON DELETE RESTRICT,
 FOREIGN KEY(source_sale_id) REFERENCES agent_sales(id) ON DELETE RESTRICT,
 FOREIGN KEY(earning_agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT,
 FOREIGN KEY(recipient_agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_network_reward_owner
 ON agent_network_reward_ledger(recipient_agent_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_network_reward_earner
 ON agent_network_reward_ledger(earning_agent_id,source_commission_id,status);

CREATE TABLE IF NOT EXISTS agent_network_payout_requests (
 id TEXT PRIMARY KEY,
 agent_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 payment_provider TEXT NOT NULL CHECK(payment_provider IN ('mtn','airtel','zamtel')),
 payment_phone TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','paid','rejected')),
 payment_reference TEXT NOT NULL DEFAULT '',
 admin_note TEXT NOT NULL DEFAULT '',
 requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 reviewed_at TEXT,
 reviewed_by TEXT NOT NULL DEFAULT '',
 paid_at TEXT,
 FOREIGN KEY(agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_network_payout_owner
 ON agent_network_payout_requests(agent_id,status,requested_at DESC);

CREATE TABLE IF NOT EXISTS agent_network_payout_allocations (
 id TEXT PRIMARY KEY,
 payout_id TEXT NOT NULL,
 reward_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(payout_id,reward_id),
 FOREIGN KEY(payout_id) REFERENCES agent_network_payout_requests(id) ON DELETE RESTRICT,
 FOREIGN KEY(reward_id) REFERENCES agent_network_reward_ledger(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_network_payout_alloc_reward
 ON agent_network_payout_allocations(reward_id);

-- If an underlying sale is later cancelled after an upline reward was paid,
-- recover that amount from the recipient's future network rewards.
CREATE TABLE IF NOT EXISTS agent_network_wallet_adjustments (
 id TEXT PRIMARY KEY,
 agent_id TEXT NOT NULL,
 source_type TEXT NOT NULL DEFAULT 'order_commission' CHECK(source_type IN ('order_commission','assisted_sale')),
 source_commission_id TEXT,
 source_sale_id TEXT,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 reason TEXT NOT NULL DEFAULT 'cancelled_order_after_network_payout',
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','recovered')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 recovered_at TEXT,
 UNIQUE(agent_id,source_commission_id),
 UNIQUE(agent_id,source_sale_id),
 CHECK((source_type='order_commission' AND source_commission_id IS NOT NULL AND source_sale_id IS NULL) OR (source_type='assisted_sale' AND source_sale_id IS NOT NULL AND source_commission_id IS NULL)),
 FOREIGN KEY(agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT,
 FOREIGN KEY(source_commission_id) REFERENCES agent_commission_ledger(id) ON DELETE RESTRICT,
 FOREIGN KEY(source_sale_id) REFERENCES agent_sales(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS agent_network_adjustment_recoveries (
 id TEXT PRIMARY KEY,
 adjustment_id TEXT NOT NULL,
 reward_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(adjustment_id,reward_id),
 FOREIGN KEY(adjustment_id) REFERENCES agent_network_wallet_adjustments(id) ON DELETE RESTRICT,
 FOREIGN KEY(reward_id) REFERENCES agent_network_reward_ledger(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_network_adjustments_owner
 ON agent_network_wallet_adjustments(agent_id,status,created_at);

-- Referral ownership is permanent and one-level-per-agent. New signup code also
-- validates the referrer and writes this table; this trigger blocks self-referrals.
CREATE TRIGGER IF NOT EXISTS trg_agent_network_relationship_no_self
BEFORE INSERT ON agent_network_relationships
WHEN NEW.parent_agent_id=NEW.child_agent_id
BEGIN
 SELECT RAISE(ABORT,'Agent cannot refer itself');
END;

CREATE TRIGGER IF NOT EXISTS trg_agent_network_relationship_no_cycle
BEFORE INSERT ON agent_network_relationships
WHEN EXISTS (
 WITH RECURSIVE ancestors(agent_id) AS (
  SELECT NEW.parent_agent_id
  UNION ALL
  SELECT r.parent_agent_id
  FROM agent_network_relationships r
  JOIN ancestors a ON r.child_agent_id=a.agent_id
 )
 SELECT 1 FROM ancestors WHERE agent_id=NEW.child_agent_id
)
BEGIN
 SELECT RAISE(ABORT,'Agent referral would create a network cycle');
END;

-- Remember which stock pool funded an approved assisted sale so a later reversal can restore it correctly.
ALTER TABLE agent_sales ADD COLUMN agent_stock_source TEXT NOT NULL DEFAULT '';
