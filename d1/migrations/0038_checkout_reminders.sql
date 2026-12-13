-- Customer-approved abandoned checkout reminders. Additive and idempotent.
-- Contact data is stored only after the customer explicitly requests one reminder.
CREATE TABLE IF NOT EXISTS checkout_reminders (
 id TEXT PRIMARY KEY,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 customer_name TEXT NOT NULL DEFAULT '',
 items_json TEXT NOT NULL DEFAULT '[]',
 consented_at TEXT NOT NULL,
 scheduled_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','cancelled','failed')),
 sent_at TEXT,
 attempt_count INTEGER NOT NULL DEFAULT 0,
 error_message TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_checkout_reminders_due ON checkout_reminders(status,scheduled_at);

INSERT OR IGNORE INTO communication_automations(automation_key,name,description,enabled,approval_required,config_json)
VALUES('checkout_reminder','Customer-requested checkout reminder','Send one reminder two hours after checkout only when a customer explicitly requests it. Automatically cancel when an order is placed.',1,0,'{"delay_hours":2,"frequency_cap":1,"consent_required":true}');
