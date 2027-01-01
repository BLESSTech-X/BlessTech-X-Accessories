-- Establish a per-agent starting point for live notifications.
-- Existing historical notifications remain in their tables for audit/history,
-- but are not replayed into an agent's new notification feed.
ALTER TABLE agent_accounts ADD COLUMN notification_started_at TEXT;
CREATE INDEX IF NOT EXISTS idx_agent_notifications_agent_created
ON agent_notifications(agent_id, created_at DESC);
