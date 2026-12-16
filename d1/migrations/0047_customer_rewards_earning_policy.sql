-- PhoneYa2 published loyalty earning policy and duplicate-safe order awards.
-- Earn 1 point per K10 of eligible order value (minor units: 1,000 = K10).
-- 100 points represent K10 in future checkout redemption.
CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_reward_order_earn_once
  ON customer_reward_ledger(reference_type, reference_id)
  WHERE entry_type='earn' AND reference_type='order' AND reference_id<>'';
