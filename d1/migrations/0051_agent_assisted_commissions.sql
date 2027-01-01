-- Complete assisted-sale accounting: product-cost evidence, payout allocations and recovery history.
ALTER TABLE agent_sales ADD COLUMN product_cost_minor INTEGER;
ALTER TABLE agent_sales ADD COLUMN gross_profit_minor INTEGER;
ALTER TABLE agent_sales ADD COLUMN commission_status TEXT NOT NULL DEFAULT 'pending_review'
 CHECK(commission_status IN ('needs_cost','pending_review','available','reversed'));

CREATE TABLE IF NOT EXISTS agent_assisted_payout_allocations (
 id TEXT PRIMARY KEY,
 payout_id TEXT NOT NULL,
 sale_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(payout_id,sale_id),
 FOREIGN KEY(payout_id) REFERENCES agent_payout_requests(id) ON DELETE RESTRICT,
 FOREIGN KEY(sale_id) REFERENCES agent_sales(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_assisted_payout_sale ON agent_assisted_payout_allocations(sale_id);

CREATE TABLE IF NOT EXISTS agent_assisted_wallet_adjustments (
 id TEXT PRIMARY KEY,
 agent_id TEXT NOT NULL,
 sale_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 reason TEXT NOT NULL DEFAULT 'reversed_assisted_sale_after_payout',
 status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','recovered')),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 recovered_at TEXT,
 UNIQUE(agent_id,sale_id),
 FOREIGN KEY(agent_id) REFERENCES agent_accounts(agent_id) ON DELETE RESTRICT,
 FOREIGN KEY(sale_id) REFERENCES agent_sales(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS agent_assisted_adjustment_recoveries (
 id TEXT PRIMARY KEY,
 adjustment_id TEXT NOT NULL,
 payout_id TEXT NOT NULL,
 amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(adjustment_id,payout_id),
 FOREIGN KEY(adjustment_id) REFERENCES agent_assisted_wallet_adjustments(id) ON DELETE RESTRICT,
 FOREIGN KEY(payout_id) REFERENCES agent_payout_requests(id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_agent_assisted_adjustments_owner
 ON agent_assisted_wallet_adjustments(agent_id,status,created_at);
