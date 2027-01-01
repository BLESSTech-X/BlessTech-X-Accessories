// PhoneYa2 Agent Network admin API. All access is protected by the existing Command Centre session.
import {getAdminSession} from "../_auth.js";
import {applyAgentCommissionRecoveries,buildAgentNetworkRewardStatements,applyAgentNetworkRecoveries,reverseAgentNetworkRewards} from "../_agent-finance.js";
import {recordAdminActivity} from "../_activity.js";
import {getProducts,syncProductCodes} from "./agent-network.js";
const H={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
const rows=r=>r?.results||[];
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:H});
const fail=(m,s=400)=>json({ok:false,error:m},s);
function sameOrigin(r){const o=r.headers.get("origin");if(!o)return r.method==="GET"||r.headers.get("sec-fetch-site")==="same-origin";try{return new URL(o).host===new URL(r.url).host;}catch{return false;}}
async function syncCatalogueForAdmin(db,env,request){
 const products=await getProducts({request,env});
 await syncProductCodes(db,products);
 return products;
}
function normalizeBands(input){if(!Array.isArray(input))return[];if(input.some(x=>x.up_from_minor!=null))return input.map(x=>({up_from_minor:Number(x.up_from_minor),rate:Number(x.rate)})).sort((a,b)=>a.up_from_minor-b.up_from_minor);let lower=0;return input.map(x=>{const row={up_from_minor:lower,rate:Number(x.rate)};if(x.up_to_minor!=null)lower=Number(x.up_to_minor);return row;}).sort((a,b)=>a.up_from_minor-b.up_from_minor);}
function commissionRate(amount,bands){const list=normalizeBands(bands);let selected=list[0];for(const band of list){if(amount>=band.up_from_minor)selected=band;else break;}return Number(selected?.rate||0);}
async function settings(db){const r=await db.prepare("SELECT setting_key,setting_value FROM agent_commission_settings").all();return Object.fromEntries(rows(r).map(x=>[x.setting_key,x.setting_value]));}
async function reconcile(db,orderId){
 const order=await db.prepare("SELECT * FROM orders WHERE id=?").bind(orderId).first();
 if(!order)return fail("Order not found.",404);
 if(!order.agent_code)return fail("This order has no verified agent attribution.",409);
 if(order.status!=="delivered")return fail("The order must be delivered before commission can be reviewed.",409);
 const exists=await db.prepare("SELECT id,status FROM agent_commission_ledger WHERE order_id=?").bind(orderId).first();
 if(exists)return json({ok:true,already_recorded:true});
 const items=await db.prepare("SELECT product_slug,quantity,unit_price_minor,line_total_minor FROM order_items WHERE order_id=?").bind(orderId).all();
 const cfg=await settings(db);let bands=[];try{bands=JSON.parse(cfg.bands_json||"[]");}catch{}
 let subtotal=0,totalCost=0,rawCommission=0,commission=0,allCostsKnown=true;const breakdown=[];
 for(const item of rows(items)){
  const line=Math.max(0,Number(item.line_total_minor||0)),unitPrice=Math.max(0,Number(item.unit_price_minor||0)),qty=Math.max(1,Number(item.quantity||1)),rate=commissionRate(unitPrice,bands),calculated=Math.round(line*rate/100);
  const rule=await db.prepare("SELECT cost_minor,commission_profit_cap_pct,commission_enabled FROM agent_product_rules WHERE product_slug=?").bind(item.product_slug).first();
  const known=!!rule&&rule.cost_minor!==null&&rule.cost_minor!==undefined;
  if(!known)allCostsKnown=false;
  const cost=known?Math.max(0,Number(rule.cost_minor))*qty:0,profit=known?line-cost:0,capPct=Number(rule?.commission_profit_cap_pct??30);
  const capped=known&&Number(rule?.commission_enabled??1)===1?Math.min(calculated,Math.max(0,Math.floor(profit*capPct/100))):0;
  subtotal+=line;totalCost+=cost;rawCommission+=calculated;commission+=capped;
  breakdown.push({product_slug:item.product_slug,quantity:qty,unit_price_minor:unitPrice,line_total_minor:line,unit_cost_minor:known?Number(rule.cost_minor):null,rate,calculated_commission_minor:calculated,commission_profit_cap_pct:capPct,commission_enabled:Number(rule?.commission_enabled??1)===1,commission_minor:capped});
 }
 const status=allCostsKnown?"pending_review":"needs_cost";
 await db.prepare("INSERT OR IGNORE INTO agent_commission_ledger(id,agent_id,order_id,order_number,sale_amount_minor,product_cost_minor,gross_profit_minor,calculated_commission_minor,commission_minor,status,rule_snapshot_json,admin_note) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
 .bind(crypto.randomUUID(),order.agent_code,order.id,order.order_number,subtotal,allCostsKnown?totalCost:null,allCostsKnown?subtotal-totalCost:null,rawCommission,commission,status,JSON.stringify({bands,method:"selling_price_bands_capped_by_product_gross_profit",currency:"ZMW",items:breakdown}),allCostsKnown?"":"Actual product cost is missing; commission is blocked until configured.").run();
 const itemSlugs=rows(items).map(x=>x.product_slug);
 if(itemSlugs.length){const ph=itemSlugs.map(()=>"?").join(",");await db.prepare("UPDATE agent_sales SET status='order_linked',linked_order_id=?,updated_at=? WHERE agent_id=? AND lower(customer_phone)=lower(?) AND status IN ('submitted','verified') AND product_slug IN ("+ph+")").bind(order.id,new Date().toISOString(),order.agent_code,order.customer_phone,...itemSlugs).run();}
 const referral=await db.prepare("SELECT * FROM agent_referrals WHERE recruited_agent_id=? AND status='tracking'").bind(order.agent_code).first();
 if(referral){const count=await db.prepare("SELECT COUNT(*) n FROM orders WHERE agent_code=? AND status='delivered'").bind(order.agent_code).first();if(Number(count?.n||0)>=Number(referral.milestone_sales||5)){await db.prepare("UPDATE agent_referrals SET status='earned',earned_at=? WHERE id=? AND status='tracking'").bind(new Date().toISOString(),referral.id).run();await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),referral.referrer_agent_id,"agent-recruit-reward:"+referral.id,"Agent referral milestone achieved","Your invited agent has reached the verified sales milestone. Your one-time recruitment reward is awaiting PhoneYa2 review.","/agents/network.html").run();}}
 return json({ok:true,status,calculated_commission_minor:rawCommission,commission_minor:commission,message:allCostsKnown?"Commission calculated using actual product costs and the saved profit cap.":"Commission is blocked until actual product costs are configured."});
}

async function handleRequest({request,env}){if(!sameOrigin(request))return fail("Cross-origin request blocked.",403);if(!env.DB)return fail("D1 database unavailable.",503);const adminSession=await getAdminSession(request,env);if(!adminSession)return fail("Administrator sign-in required.",401);const db=env.DB,url=new URL(request.url);
if(request.method==="GET"){const view=url.searchParams.get("view")||"overview";
if(view==="overview"){const [agents,sales,payouts,ledger,revenue]=await Promise.all([db.prepare("SELECT status,COUNT(*) n FROM agent_accounts GROUP BY status").all(),db.prepare("SELECT COUNT(*) n FROM agent_sales WHERE status='submitted'").first(),db.prepare("SELECT COUNT(*) n FROM agent_payout_requests WHERE status='requested'").first(),db.prepare("SELECT status,COALESCE(SUM(commission_minor),0) total FROM agent_commission_ledger GROUP BY status").all(),db.prepare("SELECT COUNT(*) n,COALESCE(SUM(total_amount_minor),0) amount FROM orders WHERE agent_code<>'' AND status='delivered'").first()]);return json({ok:true,agents:rows(agents),assisted_sales:Number(sales?.n||0),payout_requests:Number(payouts?.n||0),delivered_orders:Number(revenue?.n||0),revenue_minor:Number(revenue?.amount||0),commissions:rows(ledger)});}
if(view==="agents"){const r=await db.prepare("SELECT a.agent_id,a.email,a.phone,a.status,a.created_at,a.referred_by_agent_id,a.referral_code_used,CASE WHEN a.referred_by_agent_id='' THEN 'independent' ELSE 'referred' END recruitment_source,COALESCE(NULLIF(rp.display_name,''),a.referred_by_agent_id,'') referred_by_name,p.display_name,p.profile_image_url,(SELECT COUNT(*) FROM orders o WHERE o.agent_code=a.agent_id AND o.status='delivered') sales FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id LEFT JOIN agent_profiles rp ON rp.agent_id=a.referred_by_agent_id ORDER BY a.created_at DESC LIMIT 500").all();return json({ok:true,agents:rows(r)});}if(view==="communications"){
 const [history,active,agents]=await Promise.all([
  db.prepare("SELECT title,message,created_at,COUNT(*) recipients,SUM(CASE WHEN read_at IS NOT NULL THEN 1 ELSE 0 END) read_count FROM agent_notifications WHERE event_key LIKE 'admin-broadcast:%' GROUP BY title,message,created_at ORDER BY created_at DESC LIMIT 50").all(),
  db.prepare("SELECT COUNT(*) n FROM agent_accounts WHERE status='active'").first(),
  db.prepare("SELECT a.agent_id,COALESCE(NULLIF(p.display_name,''),a.agent_id) display_name FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id WHERE a.status='active' ORDER BY display_name COLLATE NOCASE LIMIT 500").all()
 ]);
 return json({ok:true,active_agents:Number(active?.n||0),agents:rows(agents),broadcasts:rows(history)});
}
if(view==="sales"){const catalogue=await syncCatalogueForAdmin(db,env,request);const imageBySlug=new Map(catalogue.map(p=>[p.slug,p.image||""]));const [s,o,c]=await Promise.all([db.prepare("SELECT s.*,a.email,p.display_name,p.profile_image_url,c.product_name,o.order_number,o.status order_status,(SELECT COUNT(*) FROM agent_sales d WHERE d.id<>s.id AND lower(d.customer_phone)=lower(s.customer_phone) AND d.product_slug=s.product_slug AND d.status NOT IN ('rejected','cancelled') AND d.created_at>datetime(s.created_at,'-30 days')) duplicate_count,(SELECT COUNT(*) FROM orders x JOIN order_items xi ON xi.order_id=x.id WHERE lower(x.customer_phone)=lower(s.customer_phone) AND xi.product_slug=s.product_slug AND x.status<>'cancelled' AND x.created_at>datetime(s.created_at,'-30 days')) online_order_matches FROM agent_sales s JOIN agent_accounts a ON a.agent_id=s.agent_id LEFT JOIN agent_profiles p ON p.agent_id=s.agent_id LEFT JOIN agent_product_codes c ON c.product_slug=s.product_slug LEFT JOIN orders o ON o.id=s.linked_order_id ORDER BY s.created_at DESC LIMIT 500").all(),db.prepare("SELECT id,order_number,agent_code,fulfilment_source,fulfilment_agent_id,fulfilment_status,status,total_amount_minor,customer_name,customer_phone,customer_email,delivery_address,created_at FROM orders WHERE agent_code<>'' ORDER BY created_at DESC LIMIT 500").all(),db.prepare("SELECT * FROM agent_commission_ledger ORDER BY created_at DESC LIMIT 500").all()]);return json({ok:true,sales:rows(s).map(x=>({...x,product_image:imageBySlug.get(x.product_slug)||""})),orders:rows(o),commissions:rows(c)});}
if(view==="payouts"){const r=await db.prepare("SELECT p.*,a.agent_id,a.email,pr.display_name FROM agent_payout_requests p JOIN agent_accounts a ON a.agent_id=p.agent_id LEFT JOIN agent_profiles pr ON pr.agent_id=a.agent_id ORDER BY p.requested_at DESC LIMIT 500").all();return json({ok:true,payouts:rows(r)});}
if(view==="inventory"){await syncCatalogueForAdmin(db,env,request);const [stock,agents,products,movements]=await Promise.all([db.prepare("SELECT i.*,a.agent_id,p.display_name,c.product_name,c.product_code FROM agent_inventory i JOIN agent_accounts a ON a.agent_id=i.agent_id LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id LEFT JOIN agent_product_codes c ON c.product_slug=i.product_slug ORDER BY p.display_name,c.product_name").all(),db.prepare("SELECT agent_id FROM agent_accounts WHERE status='active' ORDER BY agent_id").all(),db.prepare("SELECT product_slug,product_code,product_name,stock,active FROM agent_product_codes ORDER BY product_name").all(),db.prepare("SELECT m.*,p.display_name,c.product_name FROM agent_inventory_movements m LEFT JOIN agent_profiles p ON p.agent_id=m.agent_id LEFT JOIN agent_product_codes c ON c.product_slug=m.product_slug ORDER BY m.created_at DESC LIMIT 150").all()]);return json({ok:true,inventory:rows(stock),agents:rows(agents),products:rows(products),movements:rows(movements)});}
if(view==="recruitment"){const r=await db.prepare("SELECT x.*,a.agent_id referrer_id,p.display_name referrer_name,b.agent_id recruited_id,q.display_name recruited_name FROM agent_referrals x JOIN agent_accounts a ON a.agent_id=x.referrer_agent_id LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id JOIN agent_accounts b ON b.agent_id=x.recruited_agent_id LEFT JOIN agent_profiles q ON q.agent_id=b.agent_id WHERE x.status<>'void' ORDER BY x.created_at DESC LIMIT 500").all();return json({ok:true,recruitments:rows(r)});}
if(view==="network-rewards"){const [networkSettings,rewards,payouts,relationships]=await Promise.all([db.prepare("SELECT * FROM agent_network_settings WHERE id=1").first(),db.prepare("SELECT r.*,COALESCE(l.order_number,'Assisted sale · '||s.product_code) order_number,ep.display_name earning_agent_name,rp.display_name recipient_name FROM agent_network_reward_ledger r LEFT JOIN agent_commission_ledger l ON l.id=r.source_commission_id LEFT JOIN agent_sales s ON s.id=r.source_sale_id LEFT JOIN agent_profiles ep ON ep.agent_id=r.earning_agent_id LEFT JOIN agent_profiles rp ON rp.agent_id=r.recipient_agent_id ORDER BY r.created_at DESC LIMIT 500").all(),db.prepare("SELECT p.*,a.agent_id,pr.display_name FROM agent_network_payout_requests p JOIN agent_accounts a ON a.agent_id=p.agent_id LEFT JOIN agent_profiles pr ON pr.agent_id=p.agent_id ORDER BY p.requested_at DESC LIMIT 500").all(),db.prepare("SELECT r.*,p.display_name parent_name,c.display_name child_name FROM agent_network_relationships r LEFT JOIN agent_profiles p ON p.agent_id=r.parent_agent_id LEFT JOIN agent_profiles c ON c.agent_id=r.child_agent_id ORDER BY r.created_at DESC LIMIT 500").all()]);return json({ok:true,network_settings:networkSettings||{enabled:1,level1_rate_bps:300,level2_rate_bps:300},network_rewards:rows(rewards),network_payouts:rows(payouts),network_relationships:rows(relationships)});}if(view==="activation"){
 const result=await db.prepare(`
  SELECT a.agent_id,COALESCE(NULLIF(p.display_name,''),a.agent_id) display_name,a.created_at joined_at,
   COALESCE((SELECT COUNT(*) FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified'),0)
   +COALESCE((SELECT COUNT(DISTINCT l.order_id) FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status IN ('available','paid')),0) approved_sales,
   COALESCE((SELECT COUNT(*) FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='submitted'),0)
   +COALESCE((SELECT COUNT(*) FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status='pending_review'),0) pending_sales
  FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id
  WHERE a.status='active' ORDER BY approved_sales ASC,pending_sales DESC,a.created_at ASC LIMIT 500
 `).all();
 const agents=rows(result).map(x=>({...x,approved_sales:Number(x.approved_sales||0),pending_sales:Number(x.pending_sales||0),stage:Number(x.approved_sales||0)>=5?'Consistent seller':Number(x.approved_sales||0)>=1?'First sale completed':Number(x.pending_sales||0)>0?'First sale awaiting review':'Needs first sale'}));
 return json({ok:true,agents,summary:{active_agents:agents.length,not_started:agents.filter(x=>x.approved_sales===0&&x.pending_sales===0).length,awaiting_review:agents.filter(x=>x.approved_sales===0&&x.pending_sales>0).length,first_sale:agents.filter(x=>x.approved_sales>=1&&x.approved_sales<5).length,consistent:agents.filter(x=>x.approved_sales>=5).length}});
}
if(view==="coaching"){
 const result=await db.prepare(`
  SELECT a.agent_id,COALESCE(NULLIF(p.display_name,''),a.agent_id) display_name,a.created_at joined_at,
   CAST(MAX(0,julianday('now')-julianday(a.created_at)) AS INTEGER) days_in_network,
   COALESCE((SELECT COUNT(*) FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified'),0)
    +COALESCE((SELECT COUNT(DISTINCT l.order_id) FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status IN ('available','paid')),0) lifetime_approved,
   COALESCE((SELECT COUNT(*) FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified' AND s.created_at>=datetime('now','-30 days')),0)
    +COALESCE((SELECT COUNT(DISTINCT l.order_id) FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status IN ('available','paid') AND l.created_at>=datetime('now','-30 days')),0) approved_30d,
   COALESCE((SELECT COUNT(*) FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='submitted'),0)
    +COALESCE((SELECT COUNT(*) FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status='pending_review'),0) pending_sales,
   COALESCE((SELECT COUNT(*) FROM agent_network_relationships r JOIN agent_accounts child ON child.agent_id=r.child_agent_id WHERE r.parent_agent_id=a.agent_id AND child.status='active'),0) active_recruits,
   COALESCE((SELECT COUNT(*) FROM agent_network_relationships r JOIN agent_accounts child ON child.agent_id=r.child_agent_id WHERE r.parent_agent_id=a.agent_id AND child.status='active' AND (EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=child.agent_id AND s.status='verified') OR EXISTS(SELECT 1 FROM agent_commission_ledger l WHERE l.agent_id=child.agent_id AND l.status IN ('available','paid')))),0) selling_recruits
  FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id
  WHERE a.status='active'
  ORDER BY approved_30d ASC,pending_sales DESC,days_in_network DESC LIMIT 500
 `).all();
 const agents=rows(result).map(x=>{
  const recent=Number(x.approved_30d||0),life=Number(x.lifetime_approved||0),pending=Number(x.pending_sales||0),days=Number(x.days_in_network||0);
  const stage=pending>0?'Sales awaiting review':recent>=5?'Consistent seller':recent>=1?'Building momentum':life>0?'Needs reactivation':days<=7?'New agent onboarding':'Needs first-sale support';
  const next=pending>0?'Review submitted sales':recent>=5?'Support and mentor others':recent>=1?'Help reach five approved sales':life>0?'Reconnect and restart selling':'Help choose a first product';
  return {...x,approved_30d:recent,lifetime_approved:life,pending_sales:pending,days_in_network:days,active_recruits:Number(x.active_recruits||0),selling_recruits:Number(x.selling_recruits||0),stage,next_step:next};
 });
 return json({ok:true,agents,summary:{active_agents:agents.length,new_onboarding:agents.filter(x=>x.stage==='New agent onboarding').length,first_sale_support:agents.filter(x=>x.stage==='Needs first-sale support').length,awaiting_review:agents.filter(x=>x.stage==='Sales awaiting review').length,momentum:agents.filter(x=>x.stage==='Building momentum').length,consistent:agents.filter(x=>x.stage==='Consistent seller').length,reactivation:agents.filter(x=>x.stage==='Needs reactivation').length}});
}
if(view==="leadership"){
 const result=await db.prepare(`
  SELECT a.agent_id,COALESCE(NULLIF(p.display_name,''),a.agent_id) display_name,a.created_at joined_at,
   COALESCE((SELECT COUNT(*) FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified' AND s.created_at>=datetime('now','-30 days')),0)
    +COALESCE((SELECT COUNT(DISTINCT l.order_id) FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status IN ('available','paid') AND l.created_at>=datetime('now','-30 days')),0) approved_30d,
   COALESCE((SELECT COUNT(*) FROM agent_network_relationships r JOIN agent_accounts child ON child.agent_id=r.child_agent_id WHERE r.parent_agent_id=a.agent_id AND child.status='active'),0) active_recruits,
   COALESCE((SELECT COUNT(*) FROM agent_network_relationships r JOIN agent_accounts child ON child.agent_id=r.child_agent_id WHERE r.parent_agent_id=a.agent_id AND child.status='active' AND (EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=child.agent_id AND s.status='verified') OR EXISTS(SELECT 1 FROM agent_commission_ledger l WHERE l.agent_id=child.agent_id AND l.status IN ('available','paid')))),0) selling_recruits
  FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id
  WHERE a.status='active' ORDER BY selling_recruits DESC,approved_30d DESC,active_recruits DESC LIMIT 500
 `).all();
 const agents=rows(result).map(x=>{
  const sales=Number(x.approved_30d||0),active=Number(x.active_recruits||0),selling=Number(x.selling_recruits||0);
  const status=sales>=5&&selling>=1?'Mentor conversation candidate':sales>=5?'Consistent seller · leadership potential':selling>=1?'Developing team mentor':active>=1?'Developing a team':'More evidence needed';
  const evidence=[];
  if(sales>=5)evidence.push(sales+' approved sales in the last 30 days');
  else evidence.push(sales+' approved sales in the last 30 days');
  evidence.push(active+' active direct recruits',selling+' direct recruits with approved sales');
  return {...x,approved_30d:sales,active_recruits:active,selling_recruits:selling,readiness:status,evidence};
 });
 return json({ok:true,agents,summary:{active_agents:agents.length,mentor_candidates:agents.filter(x=>x.approved_30d>=5&&x.selling_recruits>=1).length,consistent_sellers:agents.filter(x=>x.approved_30d>=5&&x.selling_recruits===0).length,developing_teams:agents.filter(x=>x.active_recruits>0&&x.selling_recruits===0).length,developing_mentors:agents.filter(x=>x.selling_recruits>0&&x.approved_30d<5).length,more_evidence:agents.filter(x=>x.active_recruits===0&&x.approved_30d<5).length}});
}
if(view==="performance"){
 const activitySql=(windowRange)=>`SELECT activity.agent_id,COALESCE(MAX(activity.display_name),activity.agent_id) display_name,SUM(activity.approved_sales) approved_sales,SUM(activity.units_sold) units_sold,SUM(activity.sales_value_minor) sales_value_minor FROM (SELECT s.agent_id,p.display_name,COUNT(*) approved_sales,SUM(COALESCE(s.quantity,1)) units_sold,SUM(COALESCE(s.estimated_sale_minor,0)) sales_value_minor FROM agent_sales s LEFT JOIN agent_profiles p ON p.agent_id=s.agent_id WHERE s.status='verified' AND s.created_at>=${windowRange} GROUP BY s.agent_id,p.display_name UNION ALL SELECT l.agent_id,p.display_name,COUNT(DISTINCT l.order_id) approved_sales,SUM(COALESCE(oi.quantity,1)) units_sold,SUM(COALESCE(oi.line_total_minor,0)) sales_value_minor FROM agent_commission_ledger l JOIN order_items oi ON oi.order_id=l.order_id LEFT JOIN agent_profiles p ON p.agent_id=l.agent_id WHERE l.status IN ('available','paid') AND l.created_at>=${windowRange} GROUP BY l.agent_id,p.display_name) activity GROUP BY activity.agent_id ORDER BY approved_sales DESC,sales_value_minor DESC LIMIT 100`;
 const [weekly,monthly,recruiters,support]=await Promise.all([
  db.prepare(activitySql("datetime('now','-7 days')")).all(),
  db.prepare(activitySql("datetime('now','start of month')")).all(),
  db.prepare("SELECT r.parent_agent_id agent_id,COALESCE(p.display_name,r.parent_agent_id) display_name,COUNT(DISTINCT r.child_agent_id) recruits,SUM(CASE WHEN child.status='active' THEN 1 ELSE 0 END) active_recruits,SUM(CASE WHEN EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=child.agent_id AND s.status='verified') OR EXISTS(SELECT 1 FROM agent_commission_ledger l WHERE l.agent_id=child.agent_id AND l.status IN ('available','paid')) THEN 1 ELSE 0 END) selling_recruits FROM agent_network_relationships r JOIN agent_accounts child ON child.agent_id=r.child_agent_id LEFT JOIN agent_profiles p ON p.agent_id=r.parent_agent_id WHERE r.created_at>=datetime('now','start of month') GROUP BY r.parent_agent_id,p.display_name ORDER BY recruits DESC,selling_recruits DESC LIMIT 100").all(),
  db.prepare("SELECT a.agent_id,COALESCE(p.display_name,a.agent_id) display_name,a.created_at joined_at,CAST(julianday('now')-julianday(a.created_at) AS INTEGER) days_in_network FROM agent_accounts a LEFT JOIN agent_profiles p ON p.agent_id=a.agent_id WHERE a.status='active' AND a.created_at<datetime('now','-7 days') AND NOT EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified' AND s.created_at>=datetime('now','-30 days')) AND NOT EXISTS(SELECT 1 FROM agent_commission_ledger l WHERE l.agent_id=a.agent_id AND l.status IN ('available','paid') AND l.created_at>=datetime('now','-30 days')) ORDER BY a.created_at ASC LIMIT 100").all()
 ]);
 const total=await db.prepare("SELECT COUNT(*) n FROM agent_accounts WHERE status='active'").first();
 return json({ok:true,periods:{weekly_label:'Last 7 days',monthly_label:'Current month'},summary:{active_agents:Number(total?.n||0),weekly_sellers:rows(weekly).length,monthly_sellers:rows(monthly).length,agents_needing_support:rows(support).length},weekly_sellers:rows(weekly),monthly_sellers:rows(monthly),monthly_recruiters:rows(recruiters),support_agents:rows(support)});
}
if(view==="intelligence"){
 const [agentTotals,recruiters,sellers,products,commissionRows,rewardRows,activeSellers]=await Promise.all([
  db.prepare("SELECT COUNT(*) total,SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) active,SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) pending,SUM(CASE WHEN status='suspended' THEN 1 ELSE 0 END) suspended FROM agent_accounts").first(),
  db.prepare("SELECT r.parent_agent_id agent_id,COALESCE(p.display_name,pa.agent_id) display_name,COUNT(DISTINCT r.child_agent_id) recruits,SUM(CASE WHEN child.status='active' THEN 1 ELSE 0 END) active_recruits,SUM(CASE WHEN EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=child.agent_id AND s.status='verified') OR EXISTS(SELECT 1 FROM agent_commission_ledger l WHERE l.agent_id=child.agent_id AND l.status IN ('available','paid')) THEN 1 ELSE 0 END) selling_recruits FROM agent_network_relationships r JOIN agent_accounts pa ON pa.agent_id=r.parent_agent_id JOIN agent_accounts child ON child.agent_id=r.child_agent_id LEFT JOIN agent_profiles p ON p.agent_id=pa.agent_id GROUP BY r.parent_agent_id,p.display_name,pa.agent_id ORDER BY recruits DESC LIMIT 100").all(),
  db.prepare("SELECT activity.agent_id,COALESCE(MAX(activity.display_name),activity.agent_id) display_name,SUM(activity.approved_sales) approved_sales,SUM(activity.units_sold) units_sold,SUM(activity.sales_value_minor) sales_value_minor,SUM(activity.commission_minor) commission_minor FROM (SELECT s.agent_id,p.display_name,COUNT(*) approved_sales,SUM(COALESCE(s.quantity,1)) units_sold,SUM(COALESCE(s.estimated_sale_minor,0)) sales_value_minor,SUM(COALESCE(s.estimated_commission_minor,0)) commission_minor FROM agent_sales s LEFT JOIN agent_profiles p ON p.agent_id=s.agent_id WHERE s.status='verified' GROUP BY s.agent_id,p.display_name UNION ALL SELECT l.agent_id,p.display_name,COUNT(*) approved_sales,COUNT(*) units_sold,SUM(COALESCE(o.total_amount_minor,0)) sales_value_minor,SUM(COALESCE(l.commission_minor,0)) commission_minor FROM agent_commission_ledger l JOIN orders o ON o.id=l.order_id LEFT JOIN agent_profiles p ON p.agent_id=l.agent_id WHERE l.status IN ('available','paid') GROUP BY l.agent_id,p.display_name) activity GROUP BY activity.agent_id ORDER BY approved_sales DESC,commission_minor DESC LIMIT 100").all(),
  db.prepare("SELECT activity.product_slug,COALESCE(MAX(activity.product_name),activity.product_slug) product_name,COUNT(*) approved_sales,SUM(activity.quantity) units_sold,SUM(activity.sales_value_minor) sales_value_minor FROM (SELECT s.product_slug,COALESCE(c.product_name,s.product_code,s.product_slug) product_name,COALESCE(s.quantity,1) quantity,COALESCE(s.estimated_sale_minor,0) sales_value_minor FROM agent_sales s LEFT JOIN agent_product_codes c ON c.product_slug=s.product_slug WHERE s.status='verified' UNION ALL SELECT oi.product_slug,COALESCE(c.product_name,oi.product_name,oi.product_slug) product_name,COALESCE(oi.quantity,1) quantity,COALESCE(oi.line_total_minor,0) sales_value_minor FROM agent_commission_ledger l JOIN orders o ON o.id=l.order_id JOIN order_items oi ON oi.order_id=o.id LEFT JOIN agent_product_codes c ON c.product_slug=oi.product_slug WHERE l.status IN ('available','paid')) activity GROUP BY activity.product_slug ORDER BY units_sold DESC,sales_value_minor DESC LIMIT 20").all(),
  db.prepare("SELECT status,COUNT(*) entries,COALESCE(SUM(commission_minor),0) total_minor FROM agent_commission_ledger GROUP BY status ORDER BY status").all(),
  db.prepare("SELECT status,COUNT(*) entries,COALESCE(SUM(reward_minor),0) total_minor FROM agent_network_reward_ledger GROUP BY status ORDER BY status").all(),
  db.prepare("SELECT COUNT(DISTINCT agent_id) n FROM (SELECT agent_id FROM agent_sales WHERE status='verified' AND created_at>=datetime('now','-30 days') UNION SELECT agent_id FROM agent_commission_ledger WHERE status IN ('available','paid') AND created_at>=datetime('now','-30 days'))").first()
 ]);
 const ledgerGross=Number((await db.prepare("SELECT COALESCE(SUM(commission_minor),0) total FROM agent_commission_ledger WHERE status IN ('available','paid')").first())?.total||0);
 const assistedGross=Number((await db.prepare("SELECT COALESCE(SUM(estimated_commission_minor),0) total FROM agent_sales WHERE status='verified'").first())?.total||0);
 const rewardsFunded=Number((await db.prepare("SELECT COALESCE(SUM(reward_minor),0) total FROM agent_network_reward_ledger WHERE status IN ('available','paid')").first())?.total||0);
 const grossCommission=ledgerGross+assistedGross;
 return json({ok:true,summary:{total_agents:Number(agentTotals?.total||0),active_agents:Number(agentTotals?.active||0),pending_agents:Number(agentTotals?.pending||0),suspended_agents:Number(agentTotals?.suspended||0),selling_agents_30d:Number(activeSellers?.n||0),gross_approved_commission_minor:grossCommission,network_rewards_funded_minor:rewardsFunded,commission_after_network_rewards_minor:grossCommission-rewardsFunded,reward_share_pct:grossCommission>0?rewardsFunded/grossCommission*100:0},recruiters:rows(recruiters),sellers:rows(sellers),products:rows(products),commission_status:rows(commissionRows),reward_status:rows(rewardRows)});
}
if(view==="products"){const [r,rules]=await Promise.all([db.prepare("SELECT * FROM agent_product_codes ORDER BY product_name").all(),db.prepare("SELECT * FROM agent_product_rules").all()]);return json({ok:true,products:rows(r),rules:rows(rules),settings:await settings(db)});}
return fail("Unknown admin view.");}
if(request.method!=="POST")return fail("Method not allowed.",405);let b;try{b=await request.json();}catch{return fail("Invalid JSON.");}const actor=adminSession.email||"command-centre",now=new Date().toISOString();
if(b.action==="inventory.issue"||b.action==="inventory.return"){
 await syncCatalogueForAdmin(db,env,request);
 const agentId=String(b.agent_id||"").trim().toUpperCase(),slug=String(b.product_slug||""),qty=Number(b.quantity);
 if(!agentId||!slug||!Number.isInteger(qty)||qty<1||qty>10000)return fail("Choose an agent and product and enter a whole quantity greater than zero.");
 const agent=await db.prepare("SELECT agent_id FROM agent_accounts WHERE agent_id=? AND status='active'").bind(agentId).first();
 if(!agent)return fail("Active agent not found.",404);
 const product=await db.prepare("SELECT product_slug,product_name,stock,active FROM agent_product_codes WHERE product_slug=?").bind(slug).first();
 if(!product)return fail("Product not found.",404);
 if(b.action==="inventory.issue"){
  if(Number(product.active)!==1)return fail("This product is not active in the Agent Catalogue. Reactivate it before issuing more stock.",409);
  const central=await db.prepare("UPDATE agent_product_codes SET stock=stock-? WHERE product_slug=? AND active=1 AND stock>=?").bind(qty,slug,qty).run();
  if(!Number(central.meta?.changes||0))return fail("Not enough central stock. Available at PhoneYa2: "+Number(product.stock||0)+".",409);
  try{
   await db.prepare("INSERT INTO agent_inventory(id,agent_id,product_slug,quantity,ownership,updated_at) VALUES(?,?,?,?,'phoneya2',?) ON CONFLICT(agent_id,product_slug,ownership) DO UPDATE SET quantity=agent_inventory.quantity+excluded.quantity,updated_at=excluded.updated_at").bind(crypto.randomUUID(),agentId,slug,qty,now).run();
   await db.prepare("INSERT INTO agent_inventory_movements(id,agent_id,product_slug,quantity_delta,movement_type,reference,actor) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),agentId,slug,qty,"issued_to_agent","Central stock issued from PhoneYa2",actor).run();
  }catch(error){try{await db.prepare("UPDATE agent_inventory SET quantity=MAX(0,quantity-?),updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2'").bind(qty,now,agentId,slug).run();}catch{}await db.prepare("UPDATE agent_product_codes SET stock=stock+? WHERE product_slug=?").bind(qty,slug).run();throw error;}
 }else{
  const returned=await db.prepare("UPDATE agent_inventory SET quantity=quantity-?,updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2' AND quantity>=?").bind(qty,now,agentId,slug,qty).run();
  if(!Number(returned.meta?.changes||0))return fail("The agent does not have that many PhoneYa2-owned units to return.",409);
  try{
   await db.prepare("UPDATE agent_product_codes SET stock=stock+? WHERE product_slug=?").bind(qty,slug).run();
   await db.prepare("INSERT INTO agent_inventory_movements(id,agent_id,product_slug,quantity_delta,movement_type,reference,actor) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),agentId,slug,-qty,"returned_to_central","Agent returned stock to PhoneYa2",actor).run();
  }catch(error){try{await db.prepare("UPDATE agent_product_codes SET stock=MAX(0,stock-?) WHERE product_slug=?").bind(qty,slug).run();}catch{}await db.prepare("UPDATE agent_inventory SET quantity=quantity+?,updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2'").bind(qty,now,agentId,slug).run();throw error;}
 }
 await recordAdminActivity(db,{key:"agent-stock:"+b.action+":"+agentId+":"+slug+":"+now,category:"inventory",type:b.action,title:b.action==="inventory.issue"?"PhoneYa2 stock issued to agent":"PhoneYa2 stock returned by agent",message:qty+" unit(s) of "+product.product_name+" "+(b.action==="inventory.issue"?"issued to ":"returned by ")+agentId+".",destination:"/admin/command-center.html",related_id:agentId,related_label:product.product_name});
 return json({ok:true,message:qty+" unit(s) "+(b.action==="inventory.issue"?"issued to ":"returned from ")+agentId+"."});
}
if(b.action==="inventory.central_adjust"){
 await syncCatalogueForAdmin(db,env,request);
 const slug=String(b.product_slug||""),qty=Number(b.quantity),note=String(b.note||"").trim().slice(0,300);
 if(!slug||!Number.isInteger(qty)||qty<0||qty>100000||note.length<5)return fail("Choose a product, enter a valid central stock count and explain the adjustment.");
 const product=await db.prepare("SELECT product_name,stock FROM agent_product_codes WHERE product_slug=?").bind(slug).first();
 if(!product)return fail("Product not found.",404);
 await db.prepare("UPDATE agent_product_codes SET stock=? WHERE product_slug=?").bind(qty,slug).run();
 await recordAdminActivity(db,{key:"central-stock-adjust:"+slug+":"+now,category:"inventory",type:"central_stock_adjusted",title:"Central stock adjusted: "+product.product_name,message:"Central stock changed from "+Number(product.stock||0)+" to "+qty+". Reason: "+note,destination:"/admin/command-center.html",related_id:slug,related_label:product.product_name});
 return json({ok:true,message:"Central stock updated."});
}
if(b.action==="inventory.set")return fail("Direct stock overwrites are retired. Use Issue stock, Return stock or Adjust central stock so every movement is accounted for.",409);
if(b.action==="agent.broadcast"){
 const title=String(b.title||"").trim().slice(0,100),message=String(b.message||"").trim().slice(0,1200),audience=String(b.audience||"all");
 if(title.length<3||message.length<5)return fail("Enter a clear announcement title and message.");
 if(!["all","inactive","new","selling","individual"].includes(audience))return fail("Choose a valid agent audience.");
 if(audience==="individual"&&!String(b.agent_id||"").trim())return fail("Choose the agent who should receive this message.");
 let sql="SELECT a.agent_id FROM agent_accounts a WHERE a.status='active'";
 if(audience==="new")sql+=" AND a.created_at>=datetime('now','-30 days')";
 if(audience==="inactive")sql+=" AND NOT EXISTS(SELECT 1 FROM orders o WHERE o.agent_code=a.agent_id AND o.status='delivered' AND o.created_at>=datetime('now','-30 days')) AND NOT EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified' AND s.created_at>=datetime('now','-30 days'))";
 if(audience==="selling")sql+=" AND (EXISTS(SELECT 1 FROM orders o WHERE o.agent_code=a.agent_id AND o.status='delivered' AND o.created_at>=datetime('now','-30 days') ) OR EXISTS(SELECT 1 FROM agent_sales s WHERE s.agent_id=a.agent_id AND s.status='verified' AND s.created_at>=datetime('now','-30 days')))";
 const selected=audience==="individual"?await db.prepare("SELECT agent_id FROM agent_accounts WHERE status='active' AND agent_id=?").bind(String(b.agent_id||"").trim().toUpperCase()).all():await db.prepare(sql+" ORDER BY a.created_at DESC").all(),recipients=rows(selected).map(x=>x.agent_id);
 if(!recipients.length)return fail("There are no active agents in this audience.",409);
 const broadcastId=crypto.randomUUID(),destination="/agents/network.html?open=notifications",statements=recipients.map(agentId=>db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),agentId,"admin-broadcast:"+broadcastId+":"+agentId,title,message,destination,now));
 for(let i=0;i<statements.length;i+=80)await db.batch(statements.slice(i,i+80));
 await recordAdminActivity(db,{key:"agent-broadcast:"+broadcastId,category:"agents",type:"agent_broadcast_sent",title:"Agent announcement sent: "+title,message:"Sent to "+recipients.length+" active agent(s). Audience: "+audience+".",priority:"normal",destination:"/admin/agents.html",related_label:title});
 return json({ok:true,recipients:recipients.length,broadcast_id:broadcastId});
}
if(b.action==="agent.reconnect"){
 const childId=String(b.agent_id||"").trim().toUpperCase(),parentId=String(b.parent_agent_id||"").trim().toUpperCase();
 if(!childId)return fail("Choose the agent whose recruiter needs correcting.");
 const child=await db.prepare("SELECT agent_id,status FROM agent_accounts WHERE agent_id=?").bind(childId).first();
 if(!child)return fail("Agent not found.",404);
 if(parentId===childId)return fail("An agent cannot recruit themselves.");
 if(parentId){
  const parent=await db.prepare("SELECT agent_id FROM agent_accounts WHERE agent_id=? AND status='active'").bind(parentId).first();
  if(!parent)return fail("Choose an active recruiting agent.",404);
  const cycle=await db.prepare("WITH RECURSIVE descendants(agent_id) AS (SELECT child_agent_id FROM agent_network_relationships WHERE parent_agent_id=? UNION SELECT r.child_agent_id FROM agent_network_relationships r JOIN descendants d ON r.parent_agent_id=d.agent_id) SELECT 1 FROM descendants WHERE agent_id=? LIMIT 1").bind(childId,parentId).first();
  if(cycle)return fail("That connection would create a circular network relationship.",409);
 }
 await db.prepare("DELETE FROM agent_network_relationships WHERE child_agent_id=?").bind(childId).run();
 await db.prepare("DELETE FROM agent_referrals WHERE recruited_agent_id=? AND status='tracking'").bind(childId).run();
 await db.prepare("UPDATE agent_accounts SET referred_by_agent_id=?,referral_code_used=COALESCE((SELECT referral_code FROM agent_accounts WHERE agent_id=?),'') ,updated_at=? WHERE agent_id=?").bind(parentId,parentId,now,childId).run();
 if(parentId){
  await db.batch([
   db.prepare("INSERT INTO agent_network_relationships(id,parent_agent_id,child_agent_id,referral_code,source,created_at) SELECT ?,?,?,referral_code,'admin_reconnect',? FROM agent_accounts WHERE agent_id=?").bind(crypto.randomUUID(),parentId,childId,now,parentId),
   db.prepare("INSERT INTO agent_referrals(id,referrer_agent_id,recruited_agent_id,status,created_at) VALUES(?,?,?,'tracking',?)").bind(crypto.randomUUID(),parentId,childId,now)
  ]);
 }
 await recordAdminActivity(db,{key:"agent-reconnect:"+childId+":"+now,category:"agents",type:"agent_reconnected",title:"Agent recruiter connection corrected",message:"Agent "+childId+" was "+(parentId?"connected to recruiter "+parentId:"set to independent registration")+".",priority:"normal",destination:"/admin/command-center.html?tab=agents",related_id:childId,related_label:childId});
 return json({ok:true,message:parentId?"Agent connected to the selected recruiter.":"Agent set to independent registration."});
}
if(b.action==="agent.delete"){
 const id=String(b.agent_id||"").trim().toUpperCase();
 if(!id||String(b.confirmation||"").trim().toUpperCase()!==id)return fail("Deletion confirmation did not match the agent ID.");
 const target=await db.prepare("SELECT agent_id FROM agent_accounts WHERE agent_id=?").bind(id).first();
 if(!target)return fail("Agent not found.",404);
 const statements=[
  db.prepare("UPDATE agent_product_codes SET stock=stock+COALESCE((SELECT SUM(i.quantity) FROM agent_inventory i WHERE i.agent_id=? AND i.product_slug=agent_product_codes.product_slug AND i.ownership='phoneya2'),0) WHERE EXISTS(SELECT 1 FROM agent_inventory i WHERE i.agent_id=? AND i.product_slug=agent_product_codes.product_slug AND i.ownership='phoneya2')").bind(id,id),
  db.prepare("UPDATE orders SET agent_code=CASE WHEN agent_code=? THEN '' ELSE agent_code END,agent_referral_code=CASE WHEN agent_code=? THEN '' ELSE agent_referral_code END,fulfilment_agent_id=CASE WHEN fulfilment_agent_id=? THEN '' ELSE fulfilment_agent_id END WHERE agent_code=? OR fulfilment_agent_id=?").bind(id,id,id,id,id),
  db.prepare("UPDATE agent_accounts SET referred_by_agent_id='',referral_code_used='' WHERE referred_by_agent_id=?").bind(id),
  db.prepare("DELETE FROM agent_network_adjustment_recoveries WHERE adjustment_id IN (SELECT id FROM agent_network_wallet_adjustments WHERE agent_id=?) OR reward_id IN (SELECT id FROM agent_network_reward_ledger WHERE earning_agent_id=? OR recipient_agent_id=?)").bind(id,id,id),
  db.prepare("DELETE FROM agent_network_payout_allocations WHERE payout_id IN (SELECT id FROM agent_network_payout_requests WHERE agent_id=?) OR reward_id IN (SELECT id FROM agent_network_reward_ledger WHERE earning_agent_id=? OR recipient_agent_id=?)").bind(id,id,id),
  db.prepare("DELETE FROM agent_assisted_adjustment_recoveries WHERE adjustment_id IN (SELECT id FROM agent_assisted_wallet_adjustments WHERE agent_id=?) OR payout_id IN (SELECT id FROM agent_payout_requests WHERE agent_id=?)").bind(id,id),
  db.prepare("DELETE FROM agent_cross_commission_recoveries WHERE adjustment_id IN (SELECT id FROM agent_wallet_adjustments WHERE agent_id=?) OR sale_id IN (SELECT id FROM agent_sales WHERE agent_id=?)").bind(id,id),
  db.prepare("DELETE FROM agent_assisted_payout_allocations WHERE payout_id IN (SELECT id FROM agent_payout_requests WHERE agent_id=?) OR sale_id IN (SELECT id FROM agent_sales WHERE agent_id=?)").bind(id,id),
  db.prepare("DELETE FROM agent_assisted_wallet_adjustments WHERE agent_id=?").bind(id),
  db.prepare("DELETE FROM agent_adjustment_recoveries WHERE adjustment_id IN (SELECT id FROM agent_wallet_adjustments WHERE agent_id=?) OR commission_id IN (SELECT id FROM agent_commission_ledger WHERE agent_id=?)").bind(id,id),
  db.prepare("DELETE FROM agent_payout_allocations WHERE payout_id IN (SELECT id FROM agent_payout_requests WHERE agent_id=?) OR commission_id IN (SELECT id FROM agent_commission_ledger WHERE agent_id=?)").bind(id,id),
  db.prepare("DELETE FROM agent_network_wallet_adjustments WHERE agent_id=? OR source_commission_id IN (SELECT id FROM agent_commission_ledger WHERE agent_id=?) OR source_sale_id IN (SELECT id FROM agent_sales WHERE agent_id=?)").bind(id,id,id),
  db.prepare("DELETE FROM agent_network_payout_requests WHERE agent_id=?").bind(id),
  db.prepare("DELETE FROM agent_network_reward_ledger WHERE earning_agent_id=? OR recipient_agent_id=? OR source_commission_id IN (SELECT id FROM agent_commission_ledger WHERE agent_id=?) OR source_sale_id IN (SELECT id FROM agent_sales WHERE agent_id=?)").bind(id,id,id,id),
  db.prepare("DELETE FROM agent_network_relationships WHERE parent_agent_id=? OR child_agent_id=?").bind(id,id),
  db.prepare("DELETE FROM agent_wallet_adjustments WHERE agent_id=?").bind(id),
  db.prepare("DELETE FROM agent_payout_requests WHERE agent_id=?").bind(id),
  db.prepare("DELETE FROM agent_commission_ledger WHERE agent_id=?").bind(id),
  db.prepare("DELETE FROM agent_sales WHERE agent_id=?").bind(id),
  db.prepare("DELETE FROM admin_notifications WHERE related_id=? OR event_key=?").bind(id,"agent-application:"+id),
  db.prepare("DELETE FROM agent_accounts WHERE agent_id=?").bind(id)
 ];
 await db.batch(statements);
 await recordAdminActivity(db,{key:"agent-permanently-deleted:"+id+":"+now,category:"agents",type:"agent_permanently_deleted",title:"Agent account permanently deleted",message:"Agent account "+id+" was permanently deleted by "+actor+". Account-linked profile, access, network, sales and wallet records were removed. PhoneYa2-owned stock was returned to central inventory; existing customer orders were retained without agent attribution.",priority:"high",destination:"/admin/command-center.html?tab=agents",related_id:id,related_label:id});
 return json({ok:true,message:"Agent account and its associated Agent Network records were permanently deleted."});
}
if(b.action==="agent.review"){
 const id=String(b.agent_id||"").trim().toUpperCase(),status=b.status;
 if(!["active","rejected","suspended"].includes(status))return fail("Invalid agent status.");
 const old=await db.prepare("SELECT status,referred_by_agent_id,referral_code_used FROM agent_accounts WHERE agent_id=?").bind(id).first();
 if(!old)return fail("Agent not found.",404);
 const note=String(b.note||"").slice(0,500);
 const changed=await db.prepare("UPDATE agent_accounts SET status=?,approved_at=CASE WHEN ?='active' THEN COALESCE(approved_at,?) ELSE approved_at END,approved_by=CASE WHEN ?='active' AND approved_by='' THEN ? ELSE approved_by END,rejection_note=?,updated_at=? WHERE agent_id=?").bind(status,status,now,status,actor,note,now,id).run();
 if(!Number(changed.meta?.changes||0))return fail("Agent status did not change. Refresh the application list.",409);
 if(status==="active"){
  if(old.status==="pending"&&old.referred_by_agent_id){
   const parent=await db.prepare("SELECT agent_id FROM agent_accounts WHERE agent_id=?").bind(old.referred_by_agent_id).first();
   if(parent){
    await db.batch([
     db.prepare("INSERT OR IGNORE INTO agent_network_relationships(id,parent_agent_id,child_agent_id,referral_code,source,created_at) VALUES(?,?,?,?, 'signup',?)").bind(crypto.randomUUID(),old.referred_by_agent_id,id,old.referral_code_used||"",now),
     db.prepare("INSERT OR IGNORE INTO agent_referrals(id,referrer_agent_id,recruited_agent_id,status,created_at) VALUES(?,?,?,'tracking',?)").bind(crypto.randomUUID(),old.referred_by_agent_id,id,now),
     db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),old.referred_by_agent_id,"agent-recruit-approved:"+id,"Your new recruit has been approved","Your referred applicant "+id+" has been approved and is now connected to your PhoneYa2 network.","/agents/network.html?open=network")
    ]);
   }
  }
  if(old.status!=="active")await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),id,"agent-approved:"+id,"Your agent application is approved","Welcome to the PhoneYa2 Agent Network. Sign in, complete your profile and start sharing product links.","/agents/network.html").run();
 }else if(status==="rejected"&&old.status==="pending"&&old.referred_by_agent_id){
  await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),old.referred_by_agent_id,"agent-recruit-rejected:"+id,"Referral application not approved","An applicant who used your invitation was not approved. Their account has not been added to your network.","/agents/network.html?open=network").run();
 }else if(status==="suspended"&&old.status!=="suspended"){
  await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),id,"agent-suspended:"+id+":"+now,"Agent account suspended","Your PhoneYa2 Agent Network access has been suspended. Please contact PhoneYa2 support for assistance.","/agents/network.html").run();
 }
 await recordAdminActivity(db,{key:"agent-review:"+id+":"+status+":"+now,category:"agents",type:"agent_status_changed",title:"Agent "+id+" "+status,message:"An agent account was marked "+status+(old.referred_by_agent_id?" · referred by "+old.referred_by_agent_id:" · independent application")+".",destination:"/admin/command-center.html",related_id:id,related_label:id});
 return json({ok:true,referral_connected:status==="active"&&old.status==="pending"&&!!old.referred_by_agent_id});
}
if(b.action==="sale.reverse"){const id=String(b.id||""),note=String(b.note||"").trim().slice(0,500);if(note.length<3)return fail("Add a clear reason for reversing this approved sale.");const sale=await db.prepare("SELECT * FROM agent_sales WHERE id=? AND status='verified'").bind(id).first();if(!sale)return fail("Approved assisted sale not found or already reversed.",404);const paidAssisted=await db.prepare("SELECT COALESCE(SUM(a.amount_minor),0) n FROM agent_assisted_payout_allocations a JOIN agent_payout_requests p ON p.id=a.payout_id WHERE a.sale_id=? AND p.status='paid'").bind(id).first();const crossRecoveries=await db.prepare("SELECT adjustment_id FROM agent_cross_commission_recoveries WHERE sale_id=?").bind(id).all();const qty=Math.max(1,Number(sale.quantity)||1),statements=[db.prepare("UPDATE agent_sales SET status='cancelled',commission_status='reversed',admin_note=?,updated_at=? WHERE id=? AND status='verified'").bind("Reversed: "+note,now,id)];if(Number(paidAssisted?.n||0)>0)statements.push(db.prepare("INSERT OR IGNORE INTO agent_assisted_wallet_adjustments(id,agent_id,sale_id,amount_minor,reason) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),sale.agent_id,id,Number(paidAssisted.n),"reversed_assisted_sale_after_payout"));if(rows(crossRecoveries).length){statements.push(db.prepare("DELETE FROM agent_cross_commission_recoveries WHERE sale_id=?").bind(id));for(const recovery of rows(crossRecoveries))statements.push(db.prepare("UPDATE agent_wallet_adjustments SET status='open',recovered_at=NULL WHERE id=?").bind(recovery.adjustment_id));}if(sale.agent_stock_source==="agent_allocation")statements.push(db.prepare("UPDATE agent_inventory SET quantity=quantity+?,updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2'").bind(qty,now,sale.agent_id,sale.product_slug));if(sale.agent_stock_source==="central_stock")statements.push(db.prepare("UPDATE agent_product_codes SET stock=stock+? WHERE product_slug=?").bind(qty,sale.product_slug));const results=await db.batch(statements);if(!Number(results?.[0]?.meta?.changes||0))return fail("This sale has already been reversed. Refresh the sales list.",409);await applyAgentCommissionRecoveries(db,sale.agent_id);if(sale.agent_stock_source==="agent_allocation")await db.prepare("INSERT INTO agent_inventory_movements(id,agent_id,product_slug,quantity_delta,movement_type,reference,actor) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),sale.agent_id,sale.product_slug,qty,"agent_sale_reversed",id,actor).run();await reverseAgentNetworkRewards(db,id,"assisted_sale");await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),sale.agent_id,"assisted-sale-reversed:"+id,"Approved sale reversed","Your previously approved sale for "+sale.product_code+" was reversed. The commission has been removed and any network rewards paid from it will be recovered from future network earnings. Reason: "+note,"/agents/network.html").run();await recordAdminActivity(db,{key:"agent-assisted-sale-reversed:"+id,category:"sales",type:"assisted_sale_reversed",title:"Assisted sale reversed",message:"Agent "+sale.agent_id+"'s approved assisted sale "+sale.product_code+" was reversed. Reason: "+note,destination:"/admin/command-center.html",related_id:id,related_label:sale.product_code});return json({ok:true});}
if(b.action==="sale.review"){
 const id=String(b.id||""),status=b.status;
 if(!["verified","rejected"].includes(status))return fail("Choose verified or rejected.");
 const sale=await db.prepare("SELECT * FROM agent_sales WHERE id=? AND status='submitted'").bind(id).first();
 if(!sale)return fail("Assisted sale record not found or already reviewed.",404);
 const productRule=await db.prepare("SELECT cost_minor,commission_profit_cap_pct,commission_enabled FROM agent_product_rules WHERE product_slug=?").bind(sale.product_slug).first();
 if(status==="verified"&&(!productRule||productRule.cost_minor===null||productRule.cost_minor===undefined))return fail("Set this product actual unit cost in Agent Network commission settings before approving. No commission or stock has been credited.",409);
 const saleAmount=Math.max(0,Number(sale.estimated_sale_minor||0)),productCost=Math.max(0,Number(productRule?.cost_minor||0))*Math.max(1,Number(sale.quantity||1)),grossProfit=saleAmount-productCost,capPct=Number(productRule?.commission_profit_cap_pct??30),calculated=Math.max(0,Number(sale.estimated_commission_minor||0)),approvedCommission=Number(productRule?.commission_enabled??1)===1?Math.min(calculated,Math.max(0,Math.floor(grossProfit*capPct/100))):0;
 let stockSource="none",inventoryWarning="";
 if(status==="verified"){
  const qty=Math.max(1,Number(sale.quantity)||1);
  const allocated=await db.prepare("UPDATE agent_inventory SET quantity=quantity-?,updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2' AND quantity>=?").bind(qty,now,sale.agent_id,sale.product_slug,qty).run();
  if(Number(allocated.meta?.changes||0)){
   stockSource="agent_allocation";
  }else{
   const central=await db.prepare("UPDATE agent_product_codes SET stock=stock-? WHERE product_slug=? AND active=1 AND stock>=?").bind(qty,sale.product_slug,qty).run();
   if(Number(central.meta?.changes||0))stockSource="central_stock";
   else inventoryWarning="Approved without automatic stock deduction: the agent had no sufficient allocated units and PhoneYa2 central stock was insufficient. Reconcile the physical stock count.";
  }
  const adminNote=[String(b.note||"").trim(),inventoryWarning].filter(Boolean).join(" | ").slice(0,500);
  let updated;updated=await db.prepare("UPDATE agent_sales SET status='verified',estimated_commission_minor=?,product_cost_minor=?,gross_profit_minor=?,commission_status='available',admin_note=?,agent_stock_source=?,updated_at=? WHERE id=? AND status='submitted'").bind(approvedCommission,productCost,grossProfit,adminNote,stockSource,now,id).run();
  if(!Number(updated.meta?.changes||0)){
   if(stockSource==="agent_allocation")await db.prepare("UPDATE agent_inventory SET quantity=quantity+?,updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2'").bind(qty,now,sale.agent_id,sale.product_slug).run();
   if(stockSource==="central_stock")await db.prepare("UPDATE agent_product_codes SET stock=stock+? WHERE product_slug=?").bind(qty,sale.product_slug).run();
   return fail("This sale has already been reviewed. Refresh the sales list.",409);
  }
  if(stockSource==="agent_allocation"){
   try{
    await db.prepare("INSERT INTO agent_inventory_movements(id,agent_id,product_slug,quantity_delta,movement_type,reference,actor) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID(),sale.agent_id,sale.product_slug,-qty,"agent_sale_verified",id,actor).run();
   }catch(error){
    await db.batch([
     db.prepare("UPDATE agent_sales SET status='submitted',agent_stock_source='',updated_at=? WHERE id=? AND status='verified'").bind(now,id),
     db.prepare("UPDATE agent_inventory SET quantity=quantity+?,updated_at=? WHERE agent_id=? AND product_slug=? AND ownership='phoneya2'").bind(qty,now,sale.agent_id,sale.product_slug)
    ]);
    throw error;
   }
  }
  if(stockSource==="central_stock"){
   try{await recordAdminActivity(db,{key:"agent-sale-central-stock:"+id,category:"inventory",type:"agent_sale_central_stock",title:"Central stock reconciled for agent sale",message:qty+" unit(s) of "+sale.product_code+" deducted from central PhoneYa2 stock after approval of agent "+sale.agent_id+"'s sale.",destination:"/admin/command-center.html",related_id:id,related_label:sale.product_code});}catch(error){console.error("Central stock sale audit log failed:",String(error).slice(0,180));}
  }
  const networkRewardStatements=await buildAgentNetworkRewardStatements(db,{id:sale.id,source_type:"assisted_sale",agent_id:sale.agent_id,commission_minor:approvedCommission});
  if(networkRewardStatements.length){
    await db.batch(networkRewardStatements);
    const recipients=await db.prepare("SELECT DISTINCT r.recipient_agent_id,r.level,COALESCE(NULLIF(p.display_name,''),r.earning_agent_id) earning_name FROM agent_network_reward_ledger r LEFT JOIN agent_profiles p ON p.agent_id=r.earning_agent_id WHERE r.source_sale_id=? AND r.status='available'").bind(sale.id).all();
    for(const recipient of rows(recipients)){
     await applyAgentNetworkRecoveries(db,recipient.recipient_agent_id);
     await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),recipient.recipient_agent_id,"network-reward:sale:"+sale.id+":"+recipient.recipient_agent_id+":"+recipient.level,"Your network generated a reward","A qualifying approved sale by "+recipient.earning_name+" generated a Level "+Number(recipient.level)+" network reward for you. Check your Network Wallet for the amount currently available after any recovery offsets.","/agents/network.html?open=wallet").run();
    }
   }
 }else{
  const updated=await db.prepare("UPDATE agent_sales SET status='rejected',admin_note=?,updated_at=? WHERE id=? AND status='submitted'").bind(String(b.note||"").slice(0,500),now,id).run();
  if(!Number(updated.meta?.changes||0))return fail("This sale has already been reviewed. Refresh the sales list.",409);
 }
 const stockMessage=status!=="verified"?"":stockSource==="agent_allocation"?" Sold units were deducted from the agent's allocated stock.":stockSource==="central_stock"?" Sold units were deducted from PhoneYa2 central stock.":" Stock needs a manual physical-count reconciliation.";
 const notification=status==="verified"?"Your sale for "+sale.product_code+" was approved. Gross commission of ZMW "+(approvedCommission/100).toFixed(2)+" has been recorded before any applicable network reward deductions and recovery offsets."+stockMessage:"Your sale for "+sale.product_code+" was rejected. Admin note: "+String(b.note||"No reason supplied.");
 await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),sale.agent_id,"assisted-sale-review:"+id,"Assisted sale reviewed",notification,"/agents/network.html").run();
 await recordAdminActivity(db,{key:"agent-assisted-sale:"+id+":"+status,category:"sales",type:"assisted_sale_reviewed",title:"Assisted sale "+status,message:"Agent "+sale.agent_id+" submitted product "+sale.product_code+"; the record was "+status+"."+stockMessage,destination:"/admin/command-center.html",related_id:id,related_label:sale.product_code});
 return json({ok:true,stock_source:stockSource,inventory_warning:inventoryWarning});
}
if(b.action==="fulfilment.confirm"){
 const id=String(b.order_id||"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(id))return fail("Enter a valid order.",400);
 const order=await db.prepare("SELECT id,order_number,status,fulfilment_status,fulfilment_agent_id,agent_code FROM orders WHERE id=?").bind(id).first();
 if(!order)return fail("Order not found.",404);
 if(!order.fulfilment_agent_id||!order.agent_code)return fail("This order is not assigned to an agent.",409);
 if(order.status==="cancelled")return fail("A cancelled order cannot be confirmed as delivered.",409);
 if(order.status==="delivered"&&order.fulfilment_status==="confirmed")return reconcile(db,id);
 if(order.fulfilment_status!=="delivery_reported")return fail("The agent has not reported this delivery as complete. Review the fulfilment steps first.",409);
 const updated=await db.prepare("UPDATE orders SET status='delivered',fulfilment_status='confirmed',updated_at=? WHERE id=? AND status<>'cancelled' AND fulfilment_status='delivery_reported' AND fulfilment_agent_id IS NOT NULL AND agent_code<>''").bind(now,id).run();
 if(!Number(updated.meta?.changes||0)){
  const latest=await db.prepare("SELECT status,fulfilment_status FROM orders WHERE id=?").bind(id).first();
  if(latest?.status==="delivered"&&latest?.fulfilment_status==="confirmed")return reconcile(db,id);
  return fail("Delivery status changed before confirmation. Refresh the orders list and review it again.",409);
 }
 try{await recordAdminActivity(db,{key:"agent-delivery-confirmed:"+id,category:"orders",type:"agent_delivery_confirmed",title:"Agent delivery confirmed for "+(order.order_number||id),message:"PhoneYa2 confirmed the agent-reported delivery. The order is now marked delivered and eligible for commission reconciliation.",priority:"high",destination:"/admin/command-center.html",related_id:id,related_label:order.order_number||id});}catch(error){console.error("Agent delivery activity log failed:",String(error).slice(0,180));}
 return reconcile(db,id);
}
if(b.action==="commission.reconcile")return reconcile(db,String(b.order_id||""));
if(b.action==="recruitment.paid"){const id=String(b.id||"");const ref=await db.prepare("SELECT * FROM agent_referrals WHERE id=? AND status='earned'").bind(id).first();if(!ref)return fail("Earned recruitment reward not found.",404);await db.prepare("UPDATE agent_referrals SET status='paid',paid_at=? WHERE id=? AND status='earned'").bind(now,id).run();await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),ref.referrer_agent_id,"agent-recruit-paid:"+id,"Recruitment reward paid","Your one-time recruitment milestone reward has been marked as paid by PhoneYa2.","/agents/network.html").run();return json({ok:true});}
if(b.action==="commission.approve"){const id=String(b.id||"");const entry=await db.prepare("SELECT id,agent_id,commission_minor,order_number FROM agent_commission_ledger WHERE id=? AND status='pending_review'").bind(id).first();if(!entry)return fail("Commission entry not found or already reviewed.",404);const rewardStatements=await buildAgentNetworkRewardStatements(db,entry);const results=await db.batch([db.prepare("UPDATE agent_commission_ledger SET status='available',approved_at=?,eligible_at=? WHERE id=? AND status='pending_review'").bind(now,now,id),...rewardStatements]);const changed=Number(results?.[0]?.meta?.changes||0);if(changed){const recipients=await db.prepare("SELECT DISTINCT r.recipient_agent_id,r.level,COALESCE(NULLIF(p.display_name,''),r.earning_agent_id) earning_name FROM agent_network_reward_ledger r LEFT JOIN agent_profiles p ON p.agent_id=r.earning_agent_id WHERE r.source_commission_id=? AND r.status='available'").bind(id).all();for(const row of rows(recipients)){await applyAgentNetworkRecoveries(db,row.recipient_agent_id);await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),row.recipient_agent_id,"network-reward:order:"+id+":"+row.recipient_agent_id+":"+row.level,"Your network generated a reward","A qualifying approved sale by "+row.earning_name+" generated a Level "+Number(row.level)+" network reward for you. Check your Network Wallet for the amount currently available after any recovery offsets.","/agents/network.html?open=wallet").run();}await applyAgentCommissionRecoveries(db,entry.agent_id);await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),entry.agent_id,"commission-approved:"+id,"Commission approved","Your commission for order "+entry.order_number+" is now available after network reward deductions and any recovery offsets.","/agents/network.html").run();await recordAdminActivity(db,{key:"agent-commission-approved:"+id,category:"sales",type:"commission_approved",title:"Agent commission approved",message:"Commission for order "+entry.order_number+" was approved for agent "+entry.agent_id+". Network rewards were allocated according to the saved two-level settings.",priority:"high",destination:"/admin/agents.html",related_id:id,related_label:entry.order_number});}return json({ok:true,changes:changed,network_rewards_created:rewardStatements.length});}
if(b.action==="payout.review"){const id=String(b.id||""),status=b.status,row=await db.prepare("SELECT * FROM agent_payout_requests WHERE id=?").bind(id).first();if(!row)return fail("Payout not found.",404);if(status==="paid"){if(row.status!=="approved")return fail("Approve the request before marking it paid.",409);const paymentReference=String(b.reference||"").trim().slice(0,120);if(!paymentReference)return fail("Enter the mobile-money payment reference before marking this withdrawal paid.");await applyAgentCommissionRecoveries(db,row.agent_id);const led=await db.prepare("SELECT l.id,l.commission_minor,COALESCE((SELECT SUM(pa.amount_minor) FROM agent_payout_allocations pa JOIN agent_payout_requests pr ON pr.id=pa.payout_id WHERE pa.commission_id=l.id AND pr.status='paid'),0) paid,COALESCE((SELECT SUM(ar.amount_minor) FROM agent_adjustment_recoveries ar WHERE ar.commission_id=l.id),0) recovered,COALESCE((SELECT SUM(n.reward_minor) FROM agent_network_reward_ledger n WHERE n.source_commission_id=l.id AND n.status='available'),0) network_deducted FROM agent_commission_ledger l WHERE l.agent_id=? AND l.status='available' ORDER BY l.created_at ASC").bind(row.agent_id).all();const assistedDebts=await db.prepare("SELECT a.id,a.amount_minor,COALESCE((SELECT SUM(r.amount_minor) FROM agent_assisted_adjustment_recoveries r WHERE r.adjustment_id=a.id),0) recovered FROM agent_assisted_wallet_adjustments a WHERE a.agent_id=? ORDER BY a.created_at ASC").bind(row.agent_id).all();const debtTotal=rows(assistedDebts).reduce((n,x)=>n+Math.max(0,Number(x.amount_minor)-Number(x.recovered||0)),0);let remaining=Number(row.amount_minor)+debtTotal,statements=[];for(const debt of rows(assistedDebts)){let outstanding=Math.max(0,Number(debt.amount_minor)-Number(debt.recovered||0));const take=Math.min(outstanding,debtTotal);if(take>0){statements.push(db.prepare("INSERT INTO agent_assisted_adjustment_recoveries(id,adjustment_id,payout_id,amount_minor) VALUES(?,?,?,?)").bind(crypto.randomUUID(),debt.id,id,take));statements.push(db.prepare("UPDATE agent_assisted_wallet_adjustments SET status=?,recovered_at=? WHERE id=?").bind(take>=outstanding?"recovered":"open",take>=outstanding?now:null,debt.id));remaining-=take;}}for(const item of rows(led)){const free=Math.max(0,Number(item.commission_minor)-Number(item.paid)-Number(item.recovered||0)-Number(item.network_deducted||0));if(!free)continue;const take=Math.min(free,remaining);if(take>0){statements.push(db.prepare("INSERT INTO agent_payout_allocations(id,payout_id,commission_id,amount_minor) VALUES(?,?,?,?)").bind(crypto.randomUUID(),id,item.id,take));remaining-=take;}if(remaining<=0)break;}if(remaining>0){const assisted=await db.prepare("SELECT s.id,s.estimated_commission_minor,COALESCE((SELECT SUM(a.amount_minor) FROM agent_assisted_payout_allocations a JOIN agent_payout_requests p ON p.id=a.payout_id WHERE a.sale_id=s.id AND p.status='paid'),0) paid,COALESCE((SELECT SUM(x.amount_minor) FROM agent_cross_commission_recoveries x WHERE x.sale_id=s.id),0) recovered,COALESCE((SELECT SUM(n.reward_minor) FROM agent_network_reward_ledger n WHERE n.source_sale_id=s.id AND n.status='available'),0) network_deducted FROM agent_sales s WHERE s.agent_id=? AND s.status='verified' AND s.linked_order_id IS NULL AND s.commission_status='available' ORDER BY s.created_at ASC").bind(row.agent_id).all();for(const item of rows(assisted)){const free=Math.max(0,Number(item.estimated_commission_minor)-Number(item.paid)-Number(item.recovered||0)-Number(item.network_deducted||0));if(!free)continue;const take=Math.min(free,remaining);if(take>0){statements.push(db.prepare("INSERT INTO agent_assisted_payout_allocations(id,payout_id,sale_id,amount_minor) VALUES(?,?,?,?)").bind(crypto.randomUUID(),id,item.id,take));remaining-=take;}if(remaining<=0)break;}}if(remaining>0)return fail("Available personal commission balance is no longer sufficient after network deductions.",409);statements.push(db.prepare("UPDATE agent_payout_requests SET status='paid',paid_at=?,reviewed_at=?,reviewed_by=?,payment_reference=? WHERE id=? AND status='approved'").bind(now,now,actor,paymentReference,id));await db.batch(statements);await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),row.agent_id,"payout-paid:"+id,"Withdrawal paid","Your weekly withdrawal of ZMW "+(Number(row.amount_minor)/100).toFixed(2)+" has been marked as paid. Reference: "+String(b.reference||"not supplied").slice(0,80),"/agents/network.html").run();return json({ok:true});}
if(!["approved","rejected"].includes(status))return fail("Invalid payout status.");const reviewed=await db.prepare("UPDATE agent_payout_requests SET status=?,reviewed_at=?,reviewed_by=?,admin_note=? WHERE id=? AND status='requested'").bind(status,now,actor,String(b.note||"").slice(0,500),id).run();if(!Number(reviewed.meta?.changes||0))return fail("This withdrawal has already been reviewed.",409);return json({ok:true});}
if(b.action==="network.settings.save"){const enabled=b.enabled===false||Number(b.enabled)===0?0:1,level1=Number(b.level1_rate),level2=Number(b.level2_rate);if(!Number.isFinite(level1)||!Number.isFinite(level2)||level1<0||level2<0||level1>100||level2>100||level1+level2>100)return fail("Enter valid rates. The two levels together cannot exceed 100%.");const l1=Math.round(level1*100),l2=Math.round(level2*100),old=await db.prepare("SELECT * FROM agent_network_settings WHERE id=1").first();if(!old)return fail("Network reward settings are not installed. Apply migration 0049 first.",503);await db.batch([db.prepare("UPDATE agent_network_settings SET enabled=?,level1_rate_bps=?,level2_rate_bps=?,updated_at=?,updated_by=? WHERE id=1").bind(enabled,l1,l2,now,actor),db.prepare("INSERT INTO agent_network_settings_audit(id,actor,old_enabled,new_enabled,old_level1_rate_bps,new_level1_rate_bps,old_level2_rate_bps,new_level2_rate_bps) VALUES(?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),actor,old.enabled,enabled,old.level1_rate_bps,l1,old.level2_rate_bps,l2)]);await recordAdminActivity(db,{key:"agent-network-settings:"+now,category:"agents",type:"network_reward_settings_updated",title:"Agent network reward settings updated",message:"Two-level referral reward settings were changed to "+(l1/100)+"% and "+(l2/100)+"%.",priority:"normal",destination:"/admin/agents.html",related_label:"Network rewards"});return json({ok:true});}
if(b.action==="network-payout.review"){const id=String(b.id||""),status=String(b.status||""),row=await db.prepare("SELECT * FROM agent_network_payout_requests WHERE id=?").bind(id).first();if(!row)return fail("Network withdrawal request not found.",404);if(status==="approved"){const result=await db.prepare("UPDATE agent_network_payout_requests SET status='approved',reviewed_at=?,reviewed_by=?,admin_note=? WHERE id=? AND status='requested'").bind(now,actor,String(b.note||"").slice(0,500),id).run();if(!Number(result.meta?.changes||0))return fail("This request has already been reviewed.",409);}else if(status==="rejected"){const result=await db.prepare("UPDATE agent_network_payout_requests SET status='rejected',reviewed_at=?,reviewed_by=?,admin_note=? WHERE id=? AND status IN ('requested','approved')").bind(now,actor,String(b.note||"").slice(0,500),id).run();if(!Number(result.meta?.changes||0))return fail("This request can no longer be rejected.",409);}else if(status==="paid"){if(row.status!=="approved")return fail("Approve the request before marking it paid.",409);const reference=String(b.reference||"").trim().slice(0,120);if(!reference)return fail("Enter the mobile-money payment reference before marking this withdrawal paid.");const result=await db.prepare("UPDATE agent_network_payout_requests SET status='paid',paid_at=?,reviewed_at=?,reviewed_by=?,payment_reference=? WHERE id=? AND status='approved'").bind(now,now,actor,reference,id).run();if(!Number(result.meta?.changes||0))return fail("This request has already been processed.",409);}else return fail("Choose approve, reject or paid.");const title=status==="paid"?"Network reward withdrawal paid":status==="rejected"?"Network withdrawal request declined":"Network withdrawal request approved";await db.prepare("INSERT OR IGNORE INTO agent_notifications(id,agent_id,event_key,title,message,destination) VALUES(?,?,?,?,?,?)").bind(crypto.randomUUID(),row.agent_id,"network-payout:"+id+":"+status,title,"Your network rewards withdrawal of ZMW "+(Number(row.amount_minor)/100).toFixed(2)+" is "+status+(status==="paid"?". Reference: "+String(b.reference||""):"."),"/agents/network.html").run();await recordAdminActivity(db,{key:"agent-network-payout:"+id+":"+status,category:"agents",type:"network_payout_"+status,title,message:"Network rewards withdrawal "+id+" for agent "+row.agent_id+" was "+status+".",priority:"normal",destination:"/admin/agents.html",related_id:id,related_label:row.agent_id});return json({ok:true});}
if(b.action==="product.rules.save"){
 const slug=String(b.product_slug||"").trim(),cost=Number(b.cost_minor),cap=Number(b.commission_profit_cap_pct),enabled=b.commission_enabled===false||Number(b.commission_enabled)===0?0:1;
 if(!slug||!Number.isSafeInteger(cost)||cost<0||!Number.isFinite(cap)||cap<0||cap>100)return fail("Enter a valid product, actual unit cost and profit cap.");
 const product=await db.prepare("SELECT product_slug,product_name FROM agent_product_codes WHERE product_slug=?").bind(slug).first();
 if(!product)return fail("Product not found.",404);
 await db.prepare("INSERT INTO agent_product_rules(product_slug,cost_minor,commission_profit_cap_pct,commission_enabled,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(product_slug) DO UPDATE SET cost_minor=excluded.cost_minor,commission_profit_cap_pct=excluded.commission_profit_cap_pct,commission_enabled=excluded.commission_enabled,updated_at=excluded.updated_at").bind(slug,cost,cap,enabled,now).run();
 const blockedOrders=await db.prepare("SELECT * FROM agent_commission_ledger WHERE status='needs_cost' ORDER BY created_at ASC").all();
 for(const entry of rows(blockedOrders)){
  let snapshot={};try{snapshot=JSON.parse(entry.rule_snapshot_json||"{}");}catch{}
  const savedItems=Array.isArray(snapshot.items)?snapshot.items:[];if(!savedItems.length)continue;
  const actualItems=await db.prepare("SELECT product_slug,quantity,unit_price_minor,line_total_minor FROM order_items WHERE order_id=?").bind(entry.order_id).all();
  if(!rows(actualItems).length)continue;
  let totalCost=0,totalCommission=0,allKnown=true;const revised=[];
  for(const item of rows(actualItems)){
   const itemRule=await db.prepare("SELECT cost_minor,commission_profit_cap_pct,commission_enabled FROM agent_product_rules WHERE product_slug=?").bind(item.product_slug).first();
   if(!itemRule||itemRule.cost_minor===null||itemRule.cost_minor===undefined){allKnown=false;break;}
   const saved=savedItems.find(x=>x.product_slug===item.product_slug)||{},qty=Math.max(1,Number(item.quantity||1)),line=Math.max(0,Number(item.line_total_minor||0)),rate=Number(saved.rate||0),raw=Math.round(line*rate/100),cost=Math.max(0,Number(itemRule.cost_minor))*qty,profit=line-cost,capPct=Number(itemRule.commission_profit_cap_pct??30),approved=Number(itemRule.commission_enabled??1)===1?Math.min(raw,Math.max(0,Math.floor(profit*capPct/100))):0;
   totalCost+=cost;totalCommission+=approved;revised.push({product_slug:item.product_slug,quantity:qty,unit_price_minor:Number(item.unit_price_minor||0),line_total_minor:line,unit_cost_minor:Number(itemRule.cost_minor),rate,calculated_commission_minor:raw,commission_profit_cap_pct:capPct,commission_enabled:Number(itemRule.commission_enabled??1)===1,commission_minor:approved});
  }
  if(allKnown){snapshot.items=revised;snapshot.cost_status="verified";snapshot.method="selling_price_bands_capped_by_product_gross_profit";await db.prepare("UPDATE agent_commission_ledger SET product_cost_minor=?,gross_profit_minor=?,calculated_commission_minor=?,commission_minor=?,status='pending_review',rule_snapshot_json=?,admin_note='Actual product costs verified; commission is awaiting administrator approval.' WHERE id=? AND status='needs_cost'").bind(totalCost,Number(entry.sale_amount_minor||0)-totalCost,revised.reduce((n,x)=>n+x.calculated_commission_minor,0),totalCommission,JSON.stringify(snapshot),entry.id).run();}
 }
 const legacySales=await db.prepare("SELECT * FROM agent_sales WHERE product_slug=? AND status='verified' AND commission_status='needs_cost'").bind(slug).all();
 for(const sale of rows(legacySales)){
  const saleAmount=Math.max(0,Number(sale.estimated_sale_minor||0)),unitCost=Math.max(0,cost),qty=Math.max(1,Number(sale.quantity||1)),totalCost=unitCost*qty,grossProfit=saleAmount-totalCost,raw=Math.max(0,Number(sale.estimated_commission_minor||0)),approved=enabled?Math.min(raw,Math.max(0,Math.floor(grossProfit*cap/100))):0;
  await db.prepare("UPDATE agent_sales SET estimated_commission_minor=?,product_cost_minor=?,gross_profit_minor=?,commission_status='available',updated_at=? WHERE id=? AND commission_status='needs_cost'").bind(approved,totalCost,grossProfit,now,sale.id).run();
  const existingRewards=await db.prepare("SELECT * FROM agent_network_reward_ledger WHERE source_sale_id=? AND status='available'").bind(sale.id).all();
  for(const reward of rows(existingRewards)){
   const paid=await db.prepare("SELECT COALESCE(SUM(a.amount_minor),0) n FROM agent_network_payout_allocations a JOIN agent_network_payout_requests p ON p.id=a.payout_id WHERE a.reward_id=? AND p.status='paid'").bind(reward.id).first();
   const recovered=await db.prepare("SELECT COALESCE(SUM(amount_minor),0) n FROM agent_network_adjustment_recoveries WHERE reward_id=?").bind(reward.id).first();
   const paidMinor=Number(paid?.n||0),recoveredMinor=Number(recovered?.n||0),newReward=Math.floor(approved*Number(reward.rate_bps||0)/10000);
   if(paidMinor>newReward)await db.prepare("INSERT INTO agent_network_wallet_adjustments(id,agent_id,source_type,source_sale_id,amount_minor,reason) VALUES(?,?,'assisted_sale',?,?,?) ON CONFLICT(agent_id,source_sale_id) DO UPDATE SET amount_minor=MAX(agent_network_wallet_adjustments.amount_minor,excluded.amount_minor),reason=excluded.reason").bind(crypto.randomUUID(),reward.recipient_agent_id,sale.id,paidMinor-newReward,"assisted_sale_commission_reduced_after_network_payout").run();
   await db.prepare("UPDATE agent_network_reward_ledger SET base_commission_minor=?,reward_minor=?,status='available' WHERE id=? AND status='available'").bind(approved,Math.max(newReward,paidMinor+recoveredMinor),reward.id).run();
   await applyAgentNetworkRecoveries(db,reward.recipient_agent_id);
  }
 }
 await recordAdminActivity(db,{key:"agent-product-rule:"+slug+":"+now,category:"agents",type:"agent_product_commission_rule_updated",title:"Agent commission cost rule updated",message:"Actual unit cost and profit cap updated for "+product.product_name+". "+rows(legacySales).length+" historical assisted sale(s) were cost-checked and reconciled.",priority:"normal",destination:"/admin/agents.html",related_id:slug,related_label:product.product_name});
 return json({ok:true});
}
if(b.action==="settings.save"){const bands=Array.isArray(b.bands)?b.bands:null;if(!bands||!bands.length)return fail("Add at least one commission price level.");const normalized=normalizeBands(bands);if(normalized.some(x=>!Number.isSafeInteger(x.up_from_minor)||x.up_from_minor<0||!Number.isFinite(x.rate)||x.rate<0||x.rate>100))return fail("Enter valid minimum prices and commission percentages.");if(normalized[0].up_from_minor!==0)return fail("The first price level must start at K0.");for(let n=1;n<normalized.length;n++){if(normalized[n].up_from_minor<=normalized[n-1].up_from_minor)return fail("Minimum prices must increase without duplicates.");if(normalized[n].rate>normalized[n-1].rate)return fail("Commission percentages must stay the same or decrease as prices rise.");}await db.prepare("INSERT INTO agent_commission_settings(setting_key,setting_value,updated_at) VALUES('bands_json',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at").bind(JSON.stringify(normalized),now).run();await recordAdminActivity(db,{key:"agent-commission-rules-updated:"+now,category:"agents",type:"commission_rules_updated",title:"Agent commission rules updated",message:"Commission bands were changed. Agent dashboards refresh automatically and new commission estimates use the saved settings.",priority:"normal",destination:"/admin/agents.html",related_label:"Commission settings"});return json({ok:true});}
return fail("Unknown admin action.",404);}


// Keep API failures machine-readable so the admin workspace can show the real cause instead of a JSON parse error.
export async function onRequest(context){
 try{return await handleRequest(context);}
 catch(error){
  console.error('Agent Network admin API failed:',error);
  return json({ok:false,error:'Agent Network admin API failed: '+(error?.message||'Unexpected server error')},500);
 }
}
