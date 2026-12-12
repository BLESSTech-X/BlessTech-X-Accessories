-- Customer post-delivery follow-up queue. Additive and idempotent.
CREATE TABLE IF NOT EXISTS customer_follow_up_jobs (
 id TEXT PRIMARY KEY,
 order_id TEXT NOT NULL,
 order_number TEXT NOT NULL DEFAULT '',
 customer_email TEXT NOT NULL DEFAULT '',
 customer_name TEXT NOT NULL DEFAULT '',
 trigger_key TEXT NOT NULL DEFAULT 'delivery_check_in',
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','failed','skipped')),
 scheduled_at TEXT NOT NULL,
 sent_at TEXT,
 provider_message_id TEXT NOT NULL DEFAULT '',
 error_message TEXT NOT NULL DEFAULT '',
 attempt_count INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 UNIQUE(order_id,trigger_key)
);
CREATE INDEX IF NOT EXISTS idx_customer_follow_up_due ON customer_follow_up_jobs(status,scheduled_at);

UPDATE communication_automations SET approval_required=0,description='Send one non-promotional service check-in by email three days after delivery. Runs only when enabled.' WHERE automation_key='customer_follow_up';
