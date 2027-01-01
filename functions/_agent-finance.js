// Shared, auditable agent commission recovery helpers.
const rows=r=>r?.results||[];
export async function applyAgentCommissionRecoveries(db,agentId){
 const adjustments=await db.prepare("SELECT a.id,a.amount_minor,COALESCE((SELECT SUM(r.amount_minor) FROM agent_adjustment_recoveries r WHERE r.adjustment_id=a.id),0)+COALESCE((SELECT SUM(x.amount_minor) FROM agent_cross_commission_recoveries x WHERE x.adjustment_id=a.id),0) recovered FROM agent_wallet_adjustments a WHERE a.agent_id=? ORDER BY a.created_at ASC").bind(agentId).all();
 const commissions=await db.prepare("SELECT l.id,l.commission_minor,COALESCE((SELECT SUM(pa.amount_minor) FROM agent_payout_allocations pa JOIN agent_payout_requests pr ON pr.id=pa.payout_id WHERE pa.commission_id=l.id AND pr.status='paid'),0) paid,COALESCE((SELECT SUM(ar.amount_minor) FROM agent_adjustment_recoveries ar WHERE ar.commission_id=l.id),0) recovered,COALESCE((SELECT SUM(n.reward_minor) FROM agent_network_reward_ledger n WHERE n.source_commission_id=l.id AND n.status='available'),0) network_deducted FROM agent_commission_ledger l WHERE l.agent_id=? AND l.status='available' ORDER BY l.created_at ASC").bind(agentId).all();
 const assisted=await db.prepare("SELECT s.id,s.estimated_commission_minor,COALESCE((SELECT SUM(a.amount_minor) FROM agent_assisted_payout_allocations a JOIN agent_payout_requests p ON p.id=a.payout_id WHERE a.sale_id=s.id AND p.status='paid'),0) paid,COALESCE((SELECT SUM(x.amount_minor) FROM agent_cross_commission_recoveries x WHERE x.sale_id=s.id),0) recovered,COALESCE((SELECT SUM(n.reward_minor) FROM agent_network_reward_ledger n WHERE n.source_sale_id=s.id AND n.status='available'),0) network_deducted FROM agent_sales s WHERE s.agent_id=? AND s.status='verified' AND s.linked_order_id IS NULL AND s.commission_status='available' ORDER BY s.created_at ASC").bind(agentId).all();
 const recoveryStatements=[];
 for(const adjustment of rows(adjustments)){
  let debt=Math.max(0,Number(adjustment.amount_minor)-Number(adjustment.recovered||0));
  for(const commission of rows(commissions)){
   if(debt<=0)break;
   const free=Math.max(0,Number(commission.commission_minor)-Number(commission.paid||0)-Number(commission.recovered||0)-Number(commission.network_deducted||0));
   const take=Math.min(free,debt);
   if(take>0){recoveryStatements.push(db.prepare("INSERT OR IGNORE INTO agent_adjustment_recoveries(id,adjustment_id,commission_id,amount_minor) VALUES(?,?,?,?)").bind(crypto.randomUUID(),adjustment.id,commission.id,take));commission.recovered=Number(commission.recovered||0)+take;debt-=take;}
  }
  for(const sale of rows(assisted)){
   if(debt<=0)break;
   const free=Math.max(0,Number(sale.estimated_commission_minor)-Number(sale.paid||0)-Number(sale.recovered||0)-Number(sale.network_deducted||0));
   const take=Math.min(free,debt);
   if(take>0){recoveryStatements.push(db.prepare("INSERT OR IGNORE INTO agent_cross_commission_recoveries(id,adjustment_id,sale_id,amount_minor) VALUES(?,?,?,?)").bind(crypto.randomUUID(),adjustment.id,sale.id,take));sale.recovered=Number(sale.recovered||0)+take;debt-=take;}
  }
  recoveryStatements.push(db.prepare("UPDATE agent_wallet_adjustments SET status=?,recovered_at=? WHERE id=?").bind(debt<=0?"recovered":"open",debt<=0?new Date().toISOString():null,adjustment.id));
 }
 if(recoveryStatements.length)await db.batch(recoveryStatements);
}

export async function buildAgentNetworkRewardStatements(db,source){
 if(!source?.id||!source?.agent_id)return[];
 let settings;try{settings=await db.prepare("SELECT enabled,level1_rate_bps,level2_rate_bps FROM agent_network_settings WHERE id=1").first();}catch{return[];}
 if(!settings||Number(settings.enabled)!==1)return[];
 const chain=await db.prepare("SELECT COALESCE(r1.parent_agent_id,a.referred_by_agent_id) level1,COALESCE(r2.parent_agent_id,p.referred_by_agent_id) level2 FROM agent_accounts a LEFT JOIN agent_network_relationships r1 ON r1.child_agent_id=a.agent_id LEFT JOIN agent_accounts p ON p.agent_id=COALESCE(r1.parent_agent_id,a.referred_by_agent_id) LEFT JOIN agent_network_relationships r2 ON r2.child_agent_id=p.agent_id WHERE a.agent_id=?").bind(source.agent_id).first();
 if(!chain)return[];
 const base=Math.max(0,Number(source.commission_minor)||0),sourceType=source.source_type==="assisted_sale"?"assisted_sale":"order_commission",statements=[];
 for(const [level,recipient,rate] of [[1,chain.level1,Number(settings.level1_rate_bps)||0],[2,chain.level2,Number(settings.level2_rate_bps)||0]]){
  if(!recipient||recipient===source.agent_id||rate<=0)continue;
  const active=await db.prepare("SELECT agent_id FROM agent_accounts WHERE agent_id=? AND status='active'").bind(recipient).first();
  if(!active)continue;
  const amount=Math.floor(base*rate/10000);
  if(amount<=0)continue;
  if(sourceType==="assisted_sale"){
   statements.push(db.prepare("INSERT OR IGNORE INTO agent_network_reward_ledger(id,source_type,source_sale_id,earning_agent_id,recipient_agent_id,level,rate_bps,base_commission_minor,reward_minor) VALUES(?,'assisted_sale',?,?,?,?,?,?,?)").bind(crypto.randomUUID(),source.id,source.agent_id,recipient,level,rate,base,amount));
  }else{
   statements.push(db.prepare("INSERT OR IGNORE INTO agent_network_reward_ledger(id,source_type,source_commission_id,earning_agent_id,recipient_agent_id,level,rate_bps,base_commission_minor,reward_minor) VALUES(?,'order_commission',?,?,?,?,?,?,?)").bind(crypto.randomUUID(),source.id,source.agent_id,recipient,level,rate,base,amount));
  }
 }
 return statements;
}
export async function applyAgentNetworkRecoveries(db,agentId){
 const adjustments=await db.prepare("SELECT a.id,a.amount_minor,COALESCE((SELECT SUM(r.amount_minor) FROM agent_network_adjustment_recoveries r WHERE r.adjustment_id=a.id),0) recovered FROM agent_network_wallet_adjustments a WHERE a.agent_id=? ORDER BY a.created_at ASC").bind(agentId).all();
 const rewards=await db.prepare("SELECT r.id,r.reward_minor,COALESCE((SELECT SUM(a.amount_minor) FROM agent_network_payout_allocations a JOIN agent_network_payout_requests p ON p.id=a.payout_id WHERE a.reward_id=r.id AND p.status<>'rejected'),0) allocated,COALESCE((SELECT SUM(x.amount_minor) FROM agent_network_adjustment_recoveries x WHERE x.reward_id=r.id),0) recovered FROM agent_network_reward_ledger r WHERE r.recipient_agent_id=? AND r.status='available' ORDER BY r.created_at ASC").bind(agentId).all();
 const statements=[];
 for(const adjustment of rows(adjustments)){
  let debt=Math.max(0,Number(adjustment.amount_minor)-Number(adjustment.recovered||0));
  for(const reward of rows(rewards)){
   if(debt<=0)break;
   const free=Math.max(0,Number(reward.reward_minor)-Number(reward.allocated||0)-Number(reward.recovered||0));
   const take=Math.min(free,debt);
   if(take>0){statements.push(db.prepare("INSERT OR IGNORE INTO agent_network_adjustment_recoveries(id,adjustment_id,reward_id,amount_minor) VALUES(?,?,?,?)").bind(crypto.randomUUID(),adjustment.id,reward.id,take));reward.recovered=Number(reward.recovered||0)+take;debt-=take;}
  }
  statements.push(db.prepare("UPDATE agent_network_wallet_adjustments SET status=?,recovered_at=? WHERE id=?").bind(debt<=0?"recovered":"open",debt<=0?new Date().toISOString():null,adjustment.id));
 }
 if(statements.length)await db.batch(statements);
}
export async function reverseAgentNetworkRewards(db,sourceId,sourceType="order_commission"){
 let rewards;try{rewards=sourceType==="assisted_sale"?await db.prepare("SELECT * FROM agent_network_reward_ledger WHERE source_sale_id=? AND status='available'").bind(sourceId).all():await db.prepare("SELECT * FROM agent_network_reward_ledger WHERE source_commission_id=? AND status='available'").bind(sourceId).all();}catch{return;}
 const statements=[],recipients=new Set();
 for(const reward of rows(rewards)){
  recipients.add(reward.recipient_agent_id);
  const paid=await db.prepare("SELECT COALESCE(SUM(a.amount_minor),0) n FROM agent_network_payout_allocations a JOIN agent_network_payout_requests p ON p.id=a.payout_id WHERE a.reward_id=? AND p.status='paid'").bind(reward.id).first();
  const pending=await db.prepare("SELECT DISTINCT p.id FROM agent_network_payout_allocations a JOIN agent_network_payout_requests p ON p.id=a.payout_id WHERE a.reward_id=? AND p.status IN ('requested','approved')").bind(reward.id).all();
  for(const payout of rows(pending)){
   statements.push(db.prepare("UPDATE agent_network_payout_requests SET status='rejected',reviewed_at=?,admin_note='Automatically cancelled because the underlying commission was reversed.' WHERE id=? AND status IN ('requested','approved')").bind(new Date().toISOString(),payout.id));
  }
  statements.push(db.prepare("UPDATE agent_network_reward_ledger SET status='reversed',reversal_reason='Underlying commission reversed',reversed_at=? WHERE id=? AND status='available'").bind(new Date().toISOString(),reward.id));
  const paidAmount=Number(paid?.n||0);
  if(paidAmount>0){
   statements.push(db.prepare("UPDATE agent_network_payout_requests SET status='rejected',reviewed_at=?,admin_note='Automatically cancelled because a network reward reversal created a recovery balance.' WHERE agent_id=? AND status IN ('requested','approved')").bind(new Date().toISOString(),reward.recipient_agent_id));
   if(sourceType==="assisted_sale")statements.push(db.prepare("INSERT INTO agent_network_wallet_adjustments(id,agent_id,source_type,source_sale_id,amount_minor,reason) VALUES(?,?,'assisted_sale',?,?,?) ON CONFLICT(agent_id,source_sale_id) DO UPDATE SET amount_minor=MAX(agent_network_wallet_adjustments.amount_minor,excluded.amount_minor),reason=excluded.reason").bind(crypto.randomUUID(),reward.recipient_agent_id,sourceId,paidAmount,"cancelled_assisted_sale_after_network_payout"));
   else statements.push(db.prepare("INSERT OR IGNORE INTO agent_network_wallet_adjustments(id,agent_id,source_type,source_commission_id,amount_minor,reason) VALUES(?,?,'order_commission',?,?,?)").bind(crypto.randomUUID(),reward.recipient_agent_id,sourceId,paidAmount,"cancelled_order_after_network_payout"));
  }
 }
 if(statements.length)await db.batch(statements);
 for(const recipient of recipients)await applyAgentNetworkRecoveries(db,recipient);
}
export async function reverseAgentCommissionForCancelledOrder(db,order){
 if(!order?.id)return;
 const entry=await db.prepare("SELECT * FROM agent_commission_ledger WHERE order_id=?").bind(order.id).first();
 if(!entry||entry.status==="reversed")return;
 const paid=await db.prepare("SELECT COALESCE(SUM(pa.amount_minor),0) n FROM agent_payout_allocations pa JOIN agent_payout_requests pr ON pr.id=pa.payout_id WHERE pa.commission_id=? AND pr.status='paid'").bind(entry.id).first();
 const recoveries=await db.prepare("SELECT adjustment_id FROM agent_adjustment_recoveries WHERE commission_id=?").bind(entry.id).all();
 const statements=[db.prepare("DELETE FROM agent_adjustment_recoveries WHERE commission_id=?").bind(entry.id),db.prepare("UPDATE agent_commission_ledger SET status='reversed',admin_note='Order cancelled; commission reversed. Any amount already paid is recoverable.' WHERE id=?").bind(entry.id)];
 for(const row of rows(recoveries))statements.push(db.prepare("UPDATE agent_wallet_adjustments SET status='open',recovered_at=NULL WHERE id=?").bind(row.adjustment_id));
 const paidAmount=Number(paid?.n||0);
 if(paidAmount>0)statements.push(db.prepare("INSERT OR IGNORE INTO agent_wallet_adjustments(id,agent_id,order_id,amount_minor,reason) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),entry.agent_id,entry.order_id,paidAmount,"cancelled_order_after_payout"));
 await db.batch(statements);
 await applyAgentCommissionRecoveries(db,entry.agent_id);
 await reverseAgentNetworkRewards(db,entry.id);
 await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),entry.agent_id,"commission-reversed:"+entry.id,"Commission reversed","Commission for order "+entry.order_number+" was reversed because the order was cancelled. Any amount already paid may be offset against future earnings.","/agents/network.html").run();
}
