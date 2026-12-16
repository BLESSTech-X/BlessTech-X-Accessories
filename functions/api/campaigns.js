const JSON_HEADERS={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
const SITE="https://phoneya2.pages.dev";
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});}
function esc(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function admin(request,env){const {getAdminSession,sameOrigin}=await import("../_auth.js");if(!sameOrigin(request))return null;return await getAdminSession(request,env);}
function safeCampaignUrl(value){const raw=String(value||"").trim();if(!raw)return "";try{const u=new URL(raw,SITE);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password?u.href:"";}catch{return "";}}
function validDate(value){if(!value)return null;const d=new Date(value);return Number.isFinite(d.getTime())?d.toISOString():null;}
async function emailLog(env,campaign,recipient,result){
 try{await env.DB.prepare("INSERT INTO email_activity(id,event_type,source,trigger_source,recipient_email,recipient_name,subject,status,provider,provider_message_id,error_message,campaign_id,retry_count,sent_at,metadata_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)")
 .bind(crypto.randomUUID(),campaign.audience==="partners"?"partner_service_update":"marketing_campaign","manual",campaign.audience==="partners"?"admin_partner_update":"admin_campaign_send",recipient.email||"",recipient.full_name||"",campaign.subject,result.ok?"sent":"failed","brevo",result.messageId||"",String(result.error||"").slice(0,1000),campaign.id,result.ok?new Date().toISOString():null,JSON.stringify({campaign_name:campaign.name,audience:campaign.audience})).run();}
 catch(e){console.error("D1 campaign email activity logging failed:",String(e).slice(0,180));}
}
async function partnerDeliveryNotification(env,campaign,recipient,emailResult){
 if(campaign.audience!=="partners"||!recipient.advertiser_id||!emailResult?.ok)return;
 try{
  await env.DB.prepare("INSERT OR IGNORE INTO partner_notifications(id,advertiser_id,event_key,category,kind,title,message,priority,destination,action_label) VALUES(?,?,?,?,?,?,?,?,?,?)")
   .bind(crypto.randomUUID(),recipient.advertiser_id,"partner-campaign:"+campaign.id,"communications","event","New PhoneYa2 partner update","PhoneYa2 successfully sent you a partner update by email. Open your email for the full details.","normal","notifications","View notifications").run();
 }catch(error){console.error("Partner delivery notification could not be saved:",String(error?.message||error).slice(0,180));}
}
async function sendEmail(env,campaign,r){
 if(!r.email)return{ok:false,skipped:true,error:"Partner has no email address."};
 if(!env.BREVO_API_KEY||!env.BREVO_FROM_EMAIL)return{ok:false,error:"Brevo email is not configured."};
 const isPartner=campaign.audience==="partners",unsub=SITE+"/api/subscribe?action=unsubscribe&token="+encodeURIComponent(r.confirmation_token||"");
 const clickKey=crypto.randomUUID(),clickUrl=!isPartner&&campaign.destination_url?SITE+"/api/campaign-click?campaign="+encodeURIComponent(campaign.id)+"&key="+encodeURIComponent(clickKey):"";
 const footer=isPartner?"<p style='font-size:12px;color:#687386'>This is an operational PhoneYa2 partner account update. Visit <a href='"+SITE+"/partners-dashboard/'>Partner Studio</a>.</p>":"<p style='font-size:12px;color:#687386'>You receive this because you confirmed PhoneYa2 email updates. <a href='"+esc(unsub)+"'>Unsubscribe</a>.</p>";
 const html="<div style='font-family:Arial,sans-serif;color:#18202b;max-width:640px;margin:auto;line-height:1.6'><div style='background:#151827;color:#fff;padding:20px'><b style='color:#ff8b45'>PHONEYA2 ACCESSORIES</b></div><div style='padding:22px;border:1px solid #e7eaf0'><h1 style='font-size:23px'>"+esc(campaign.subject)+"</h1><p>Hello "+esc(r.full_name||"there")+",</p><div style='white-space:pre-wrap'>"+esc(campaign.body_text)+"</div>"+(campaign.hero_image_url?"<img src='"+esc(campaign.hero_image_url)+"' alt='' style='display:block;width:100%;height:auto;border-radius:12px;margin:16px 0'>":"")+(clickUrl?"<p style='margin:22px 0'><a href='"+esc(clickUrl)+"' style='display:inline-block;background:#ff6500;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px'>"+esc(campaign.cta_label||"Shop now")+"</a></p>":"")+"</div><p style='margin-top:26px'>PhoneYa2 Team</p>"+footer+"</div></div>";
 try{const response=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":env.BREVO_API_KEY,"content-type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{name:env.BREVO_FROM_NAME||"PhoneYa2 Accessories",email:env.BREVO_FROM_EMAIL},to:[{email:r.email,name:r.full_name||""}],subject:campaign.subject,htmlContent:html,textContent:campaign.body_text+(clickUrl?"\n\n"+(campaign.cta_label||"Shop now")+": "+clickUrl:"")+"\n\nPhoneYa2 Accessories",headers:isPartner?{}:{"List-Unsubscribe":"<"+unsub+">"}})});const d=await response.json().catch(()=>({}));return response.ok?{ok:true,messageId:d.messageId||""}:{ok:false,error:"Brevo HTTP "+response.status+": "+String(d.message||d.code||"").slice(0,200)};}
 catch(e){return{ok:false,error:String(e).slice(0,200)};}
}
export async function onRequest({request,env}){
 const session=await admin(request,env);if(!session)return json({error:"Administrator sign-in required."},401);
 if(!env.DB)return json({error:"Cloudflare D1 binding DB is not configured."},503);
 try{
  if(request.method==="GET"){
   // Campaign records are the primary content. Optional audience/engagement summaries
   // must never blank the whole workspace if an older D1 database lacks a later table.
   const [campaignResult,subscriberResult,partnerResult,engagementResult,segmentResult]=await Promise.allSettled([
    env.DB.prepare("SELECT * FROM email_campaigns WHERE archived_at IS NULL ORDER BY created_at DESC LIMIT 100").all(),
    env.DB.prepare("SELECT status,COUNT(*) AS total FROM customer_subscribers GROUP BY status").all(),
    env.DB.prepare("SELECT COUNT(*) AS total FROM advertisers WHERE status IN ('active','approved') AND (TRIM(COALESCE(email,''))<>'' OR TRIM(COALESCE(phone,''))<>'')").first(),
    env.DB.prepare("SELECT e.campaign_id,SUM(CASE WHEN e.event_type='impression' THEN 1 ELSE 0 END) AS impressions,SUM(CASE WHEN e.event_type='click' THEN 1 ELSE 0 END) AS clicks,SUM(CASE WHEN e.event_type='conversion' AND o.status='delivered' THEN 1 ELSE 0 END) AS conversions,SUM(CASE WHEN e.event_type='conversion' AND o.status='delivered' THEN COALESCE(o.total_amount_minor,0)/100.0 ELSE 0 END) AS delivered_revenue FROM campaign_engagement e LEFT JOIN orders o ON o.id=e.order_id GROUP BY e.campaign_id").all(),
   env.DB.prepare("SELECT COUNT(DISTINCT CASE WHEN o.order_count>=2 THEN lower(trim(s.email)) END) AS customer_repeat,COUNT(DISTINCT CASE WHEN o.order_count=1 AND julianday('now')-julianday(o.last_order_at)<=30 THEN lower(trim(s.email)) END) AS customer_new,COUNT(DISTINCT CASE WHEN julianday('now')-julianday(o.last_order_at)>=45 THEN lower(trim(s.email)) END) AS customer_at_risk,COUNT(DISTINCT CASE WHEN julianday('now')-julianday(o.last_order_at)>30 AND julianday('now')-julianday(o.last_order_at)<45 THEN lower(trim(s.email)) END) AS customer_30day FROM customer_subscribers s INNER JOIN (SELECT lower(trim(customer_email)) AS email_key,COUNT(*) AS order_count,MAX(created_at) AS last_order_at FROM orders WHERE status='delivered' AND trim(COALESCE(customer_email,''))<>'' GROUP BY lower(trim(customer_email))) o ON lower(trim(s.email))=o.email_key WHERE s.status='subscribed'").first()
   ]);
   if(campaignResult.status!=="fulfilled")throw campaignResult.reason;
   const warnings=[];
   const summary={total:0,subscribed:0,pending:0,unsubscribed:0,bounced:0};
   if(subscriberResult.status==="fulfilled"){for(const row of subscriberResult.value.results||[]){summary.total+=Number(row.total||0);summary[row.status]=Number(row.total||0);}}
   else warnings.push("Subscriber totals are temporarily unavailable.");
   let partnerTotal=null;
   if(partnerResult.status==="fulfilled")partnerTotal=Number(partnerResult.value?.total||0);
   else warnings.push("Partner totals are temporarily unavailable.");
   const engagementRows=engagementResult.status==="fulfilled"?engagementResult.value.results||[]:[];
   if(engagementResult.status!=="fulfilled")warnings.push("Campaign engagement metrics are unavailable; campaign content is still loaded.");
   const segmentCounts=segmentResult.status==="fulfilled"?(segmentResult.value||{}):{};
   if(segmentResult.status!=="fulfilled")warnings.push("Customer segment counts are temporarily unavailable.");
   const segments={customer_repeat:Number(segmentCounts.customer_repeat||0),customer_new:Number(segmentCounts.customer_new||0),customer_at_risk:Number(segmentCounts.customer_at_risk||0),customer_30day:Number(segmentCounts.customer_30day||0)};
   const engagement=new Map(engagementRows.map(row=>[row.campaign_id,{impressions:Number(row.impressions||0),clicks:Number(row.clicks||0),conversions:Number(row.conversions||0),delivered_revenue:Number(row.delivered_revenue||0)}]));
   const campaigns=(campaignResult.value.results||[]).map(c=>({...c,engagement:engagement.get(c.id)||{impressions:0,clicks:0,conversions:0,delivered_revenue:0}}));
   return json({success:true,campaigns,subscribers:summary,partners:{total:partnerTotal},segments,warnings});
  }
  if(request.method!=="POST")return json({error:"Method not allowed."},405);
  const body=await request.json().catch(()=>null);if(!body||typeof body!=="object")return json({error:"Invalid request body."},400);
  if(body.action==="create"){
   const name=String(body.name||"").trim().slice(0,120),subject=String(body.subject||"").trim().slice(0,180),bodyText=String(body.body_text||"").trim().slice(0,12000),audienceInput=String(body.audience||"subscribed"),audience=audienceInput==="partners"?"partners":"subscribed",customerSegment=["customer_repeat","customer_new","customer_at_risk","customer_30day"].includes(audienceInput)?audienceInput:"all";
   if(name.length<2||subject.length<3||bodyText.length<5)return json({error:"Enter a campaign name, subject and message."},400);
   const hero=safeCampaignUrl(body.hero_image_url),destination=safeCampaignUrl(body.destination_url),cta=String(body.cta_label||"Shop now").trim().slice(0,60)||"Shop now";
   const channels=Array.isArray(body.channels)?body.channels.filter(x=>["email","homepage"].includes(x)):["email"];
   if(!channels.length)return json({error:"Select at least one campaign channel."},400);
   const starts=validDate(body.starts_at),ends=validDate(body.ends_at);
   if(body.starts_at&&!starts||body.ends_at&&!ends)return json({error:"Campaign dates must be valid ISO date/time values."},400);
   if(starts&&ends&&ends<=starts)return json({error:"Campaign end must be after its start."},400);
   const id=crypto.randomUUID();await env.DB.prepare("INSERT INTO email_campaigns(id,created_by,name,subject,body_text,audience,message_type,status,hero_image_url,destination_url,cta_label,starts_at,ends_at,channels_json,source_key) VALUES(?,?,?,?,?,?,?,'draft',?,?,?,?,?,?,?)")
    .bind(id,String(session.email||""),name,subject,bodyText,audience,audience==="partners"?"service":"marketing",hero,destination,cta,starts,ends,JSON.stringify(channels),customerSegment==="all"?"":"customer-segment:"+customerSegment+":"+id).run();
   const campaign=await env.DB.prepare("SELECT * FROM email_campaigns WHERE id=?").bind(id).first();return json({success:true,campaign},201);
  }
  if(body.action==="approve"||body.action==="reject"||body.action==="publish"){
   const id=String(body.id||"");if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"Invalid campaign."},400);
   const campaign=await env.DB.prepare("SELECT * FROM email_campaigns WHERE id=? AND archived_at IS NULL").bind(id).first();
   if(!campaign)return json({error:"Campaign not found."},404);
   const now=new Date().toISOString();
   if(body.action==="approve"){
    if(campaign.approval_status==="approved")return json({success:true,campaign,message:"Campaign is already approved."});
    await env.DB.prepare("UPDATE email_campaigns SET approval_status='approved',approved_by=?,approved_at=?,updated_at=? WHERE id=?").bind(String(session.email||""),now,now,id).run();
   }else if(body.action==="reject"){
    await env.DB.prepare("UPDATE email_campaigns SET approval_status='rejected',approved_by=?,approved_at=NULL,published_at=NULL,updated_at=? WHERE id=?").bind(String(session.email||""),now,id).run();
   }else{
    if(campaign.approval_status!=="approved")return json({error:"Approve this campaign before publishing."},409);
    const channels=(()=>{try{return JSON.parse(campaign.channels_json||'["email"]')}catch{return []}})();
    if(!channels.includes("homepage"))return json({error:"Add the homepage channel before publishing to the storefront."},409);
    if(campaign.ends_at&&campaign.ends_at<now)return json({error:"This campaign has expired. Update its dates before publishing."},409);
    await env.DB.prepare("UPDATE email_campaigns SET published_at=?,updated_at=? WHERE id=?").bind(now,now,id).run();
   }
   const updated=await env.DB.prepare("SELECT * FROM email_campaigns WHERE id=?").bind(id).first();
   return json({success:true,campaign:updated,message:body.action==="approve"?"Campaign approved.":body.action==="reject"?"Campaign rejected.":"Campaign published."});
  }
  if(body.action==="send"){
   const id=String(body.id||"");if(!/^[0-9a-f-]{36}$/i.test(id))return json({error:"Invalid campaign."},400);
   const campaign=await env.DB.prepare("SELECT * FROM email_campaigns WHERE id=?").bind(id).first();if(!campaign)return json({error:"Campaign not found."},404);if(campaign.approval_status!=="approved")return json({error:"Approve this campaign before sending. Drafts are never sent automatically."},409);const deliveryChannels=(()=>{try{const value=JSON.parse(campaign.channels_json||'["email"]');return Array.isArray(value)?value:[]}catch{return []}})();if(!deliveryChannels.includes("email"))return json({error:"This campaign is not configured for email delivery. Add the email channel before sending."},409);if(campaign.status==="sent")return json({error:"This campaign is already complete."},409);
   const windowNow=Date.now();
   if(campaign.starts_at){const startsAt=Date.parse(campaign.starts_at);if(Number.isFinite(startsAt)&&startsAt>windowNow)return json({error:"This campaign is scheduled to start at "+campaign.starts_at+". It cannot be sent before its start time."},409);}
   if(campaign.ends_at){const endsAt=Date.parse(campaign.ends_at);if(Number.isFinite(endsAt)&&endsAt<=windowNow)return json({error:"This campaign ended at "+campaign.ends_at+". Update its end date before sending."},409);}
   const lockToken=crypto.randomUUID(),lockNow=new Date().toISOString(),lockUntil=new Date(Date.now()+10*60*1000).toISOString();
   const lock=await env.DB.prepare("INSERT INTO campaign_send_locks(campaign_id,lock_token,locked_until,updated_at) VALUES(?,?,?,?) ON CONFLICT(campaign_id) DO UPDATE SET lock_token=excluded.lock_token,locked_until=excluded.locked_until,updated_at=excluded.updated_at WHERE campaign_send_locks.locked_until<=excluded.updated_at RETURNING lock_token").bind(id,lockToken,lockUntil,lockNow).first();
   if(!lock)return json({error:"This campaign is already being processed. Wait for the current batch to finish before retrying."},409);
   try{
   let recipients=[];
   if(campaign.audience==="partners"){
    const rows=await env.DB.prepare("SELECT id AS advertiser_id,email,owner_name AS full_name,business_name FROM advertisers WHERE status IN ('active','approved') AND TRIM(COALESCE(email,''))<>'' ORDER BY created_at ASC LIMIT 1000").all();
    recipients=(rows.results||[]).map(p=>({advertiser_id:p.advertiser_id,email:String(p.email||"").trim().toLowerCase(),full_name:p.full_name||p.business_name||"Partner"})).filter(p=>p.email);
   }else{
    const segmentMatch=String(campaign.source_key||"").match(/^customer-segment:(customer_repeat|customer_new|customer_at_risk|customer_30day):/),segment=segmentMatch?.[1]||"";
    if(segment){
     const rows=await env.DB.prepare("SELECT s.email,s.full_name,s.confirmation_token FROM customer_subscribers s INNER JOIN (SELECT lower(trim(customer_email)) AS email_key,COUNT(*) AS order_count,MAX(created_at) AS last_order_at FROM orders WHERE status='delivered' AND trim(COALESCE(customer_email,''))<>'' GROUP BY lower(trim(customer_email))) o ON lower(trim(s.email))=o.email_key WHERE s.status='subscribed' AND ((?='customer_repeat' AND o.order_count>=2) OR (?='customer_new' AND o.order_count=1 AND julianday('now')-julianday(o.last_order_at)<=30) OR (?='customer_at_risk' AND julianday('now')-julianday(o.last_order_at)>=45) OR (?='customer_30day' AND julianday('now')-julianday(o.last_order_at)>30 AND julianday('now')-julianday(o.last_order_at)<45)) ORDER BY s.created_at ASC LIMIT 1000").bind(segment,segment,segment,segment).all();
     recipients=(rows.results||[]).map(s=>({...s,email:String(s.email||"").trim().toLowerCase()}));
    }else{
     const rows=await env.DB.prepare("SELECT email,full_name,confirmation_token FROM customer_subscribers WHERE status='subscribed' ORDER BY created_at ASC LIMIT 1000").all();
     recipients=(rows.results||[]).map(s=>({...s,email:String(s.email||"").trim().toLowerCase()}));
    }
   }
   const emailHistory=await env.DB.prepare("SELECT recipient_email,status FROM email_activity WHERE campaign_id=?").bind(id).all();
   const sentSet=new Set((emailHistory.results||[]).filter(x=>["sent","delivered"].includes(String(x.status||"").toLowerCase())).map(x=>String(x.recipient_email||"").toLowerCase()));
   const attemptedSet=new Set((emailHistory.results||[]).map(x=>String(x.recipient_email||"").toLowerCase()).filter(Boolean));
   recipients=recipients.filter(r=>r.email&&!sentSet.has(r.email));
   recipients.sort((a,b)=>Number(attemptedSet.has(a.email))-Number(attemptedSet.has(b.email)));
   if(!recipients.length){const completedAt=new Date().toISOString();await env.DB.prepare("UPDATE email_campaigns SET status='sent',completed_at=?,updated_at=?,last_error='' WHERE id=?").bind(completedAt,completedAt,id).run();try{await env.DB.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"campaign-completed:"+id+":sent","communications","campaign_sent","Campaign completed",campaign.name+" finished. No remaining recipients were waiting to be processed.","normal","/admin/communications.html",id,campaign.name).run();}catch(e){console.error("Campaign notification failed:",String(e).slice(0,180));}return json({success:true,done:true,message:"Campaign complete. No remaining recipients in this audience.",processed:0,remaining:0});}
   await env.DB.prepare("UPDATE email_campaigns SET status='sending',updated_at=?,total_recipients=? WHERE id=?").bind(new Date().toISOString(),sentSet.size+recipients.length,id).run();
   const batch=recipients.slice(0,20);let sent=0,failed=0;const errors=[];
   for(const r of batch){
    const emailResult=await sendEmail(env,campaign,r);await emailLog(env,campaign,r,emailResult);
    if(emailResult.ok){sent++;await partnerDeliveryNotification(env,campaign,r,emailResult);}else{failed++;if(errors.length<3)errors.push(emailResult.error||"Delivery failed.");}
   }
   const remaining=recipients.length-batch.length,done=remaining===0,status=done?(failed?"failed":"sent"):"sending";
   const completedAt=new Date().toISOString();
   await env.DB.prepare("UPDATE email_campaigns SET status=?,updated_at=?,sent_count=sent_count+?,failed_count=failed_count+?,completed_at=?,last_error=? WHERE id=?").bind(status,completedAt,sent,failed,done?completedAt:null,errors.join(" | "),id).run();
   if(done){try{await env.DB.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID(),"campaign-completed:"+id+":"+status,"communications",status==="failed"?"campaign_failed":"campaign_sent",status==="failed"?"Campaign needs attention":"Campaign completed",campaign.name+" finished. "+sent+" delivery successes and "+failed+" failed attempts.",status==="failed"?"high":"normal","/admin/communications.html",id,campaign.name).run();}catch(e){console.error("Campaign notification failed:",String(e).slice(0,180));}}
   return json({success:true,done,processed:batch.length,sent,failed,remaining,errors,message:done?"Campaign batch completed.":"Batch processed. Select Send/Resume again to continue."});
   }finally{try{await env.DB.prepare("DELETE FROM campaign_send_locks WHERE campaign_id=? AND lock_token=?").bind(id,lockToken).run();}catch(lockError){console.error("Campaign send lock release failed:",String(lockError?.message||lockError).slice(0,180));}}
  }
  return json({error:"Unsupported action."},400);
 }catch(e){const detail=String(e?.message||e||"Unknown campaign error").slice(0,240);console.error("PhoneYa2 D1 campaign endpoint failed:",detail);return json({error:"Campaign operation failed: "+detail},503);}
}