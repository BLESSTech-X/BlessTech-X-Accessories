-- PhoneYa2 rewards redemption safeguards.
-- Every redemption must be a negative multiple of 100 points and cannot
-- take a customer's ledger balance below zero.
CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_reward_order_redeem_once
  ON customer_reward_ledger(reference_type, reference_id)
  WHERE entry_type='redeem' AND reference_type='order' AND reference_id<>'';

CREATE TRIGGER IF NOT EXISTS trg_customer_rewards_prevent_overdraft
BEFORE INSERT ON customer_reward_ledger
WHEN NEW.entry_type='redeem'
 AND (
   NEW.points >= 0
   OR NEW.points % 100 <> 0
   OR COALESCE((SELECT SUM(points) FROM customer_reward_ledger WHERE customer_id=NEW.customer_id),0) < -NEW.points
 )
BEGIN
  SELECT RAISE(ABORT, 'insufficient or invalid rewards redemption');
END;
