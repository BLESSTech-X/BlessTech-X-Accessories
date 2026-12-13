const HEADERS={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:HEADERS});}
function sameOrigin(request){const origin=request.headers.get("origin");if(!origin)return true;try{return new URL(origin).host===new URL(request.url).host;}catch{return false;}}
function clean(value,max){return String(value??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max);}
export async function onRequest({request,env}){
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 if(!sameOrigin(request))return json({error:"Cross-origin request blocked."},403);
 if(!env.DB)return json({error:"Checkout reminders are temporarily unavailable."},503);
 let body;try{body=await request.json();}catch{return json({error:"Invalid reminder request."},400);}
 const email=clean(body.email,254).toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Enter a valid email address first."},400);
 const now=new Date().toISOString();
 if(body.consent!==true){
  await env.DB.prepare("UPDATE checkout_reminders SET status='cancelled',updated_at=? WHERE email=? COLLATE NOCASE AND status IN ('pending','sending')").bind(now,email).run();
  return json({success:true,cancelled:true});
 }
 const name=clean(body.name,120);
 if(name.length<2)return json({error:"Enter your name first."},400);
 if(!Array.isArray(body.items)||body.items.length<1||body.items.length>30)return json({error:"Your cart is empty or too large."},400);
 const items=[];
 for(const item of body.items){
  const slug=clean(item?.slug,120),title=clean(item?.title,160),quantity=Number(item?.quantity);
  if(!/^[a-z0-9][a-z0-9_-]{0,119}$/i.test(slug)||!title||!Number.isInteger(quantity)||quantity<1||quantity>99)return json({error:"One or more cart items are invalid."},400);
  if(items.some(existing=>existing.slug===slug))return json({error:"Duplicate cart items are not allowed."},400);
  items.push({slug,title,quantity});
 }
 const scheduledAt=new Date(Date.now()+2*60*60*1000).toISOString();
 try{
  await env.DB.prepare("INSERT INTO checkout_reminders(id,email,customer_name,items_json,consented_at,scheduled_at,status,attempt_count,error_message,created_at,updated_at) VALUES(?,?,?,?,?,?,'pending',0,'',?,?) ON CONFLICT(email) DO UPDATE SET customer_name=excluded.customer_name,items_json=excluded.items_json,consented_at=excluded.consented_at,scheduled_at=excluded.scheduled_at,status='pending',sent_at=NULL,attempt_count=0,error_message='',created_at=excluded.created_at,updated_at=excluded.updated_at")
   .bind(crypto.randomUUID(),email,name,JSON.stringify(items),now,scheduledAt,now,now).run();
  return json({success:true,message:"Your one-time checkout reminder is scheduled."},202);
 }catch(error){console.error("PhoneYa2 checkout reminder could not be saved:",String(error?.message||error).slice(0,220));return json({error:"We could not save your reminder. Please try again."},503);}
}
