-- PhoneYa2 Agent Network: moderated recruitment attribution.
-- New applicants remain pending until an administrator approves them.
-- The intended referrer is stored on the application and only becomes a
-- permanent network relationship after approval.
ALTER TABLE agent_accounts ADD COLUMN referred_by_agent_id TEXT NOT NULL DEFAULT '';
ALTER TABLE agent_accounts ADD COLUMN referral_code_used TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_agent_accounts_referrer_status
 ON agent_accounts(referred_by_agent_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_agent_accounts_pending_created
 ON agent_accounts(status,created_at DESC);
-- Backfill existing permanent relationships so the admin application view can
-- show the original recruiter without changing historical ownership.
UPDATE agent_accounts
 SET referred_by_agent_id=COALESCE((
   SELECT r.parent_agent_id FROM agent_network_relationships r
   WHERE r.child_agent_id=agent_accounts.agent_id LIMIT 1
 ),'')
 WHERE referred_by_agent_id='';
UPDATE agent_accounts
 SET referral_code_used=COALESCE((
   SELECT r.referral_code FROM agent_network_relationships r
   WHERE r.child_agent_id=agent_accounts.agent_id LIMIT 1
 ),'')
 WHERE referral_code_used='';
