const HEADERS={"cache-control":"no-store","referrer-policy":"no-referrer","x-content-type-options":"nosniff"};
function response(message,status=400){return new Response(message,{status,headers:{"content-type":"text/plain; charset=utf-8",...HEADERS}});}
export async function onRequest({request,env}){
 if(request.method!=="GET")return response("Method not allowed.",405);
 if(!env.DB)return response("Campaign link is temporarily unavailable.",503);
 const url=new URL(request.url),id=String(url.searchParams.get("campaign")||""),key=String(url.searchParams.get("key")||"");
 if(!/^[0-9a-f-]{36}$/i.test(id)||!/^[0-9a-f-]{36}$/i.test(key))return response("This campaign link is invalid.",400);
 try{
  const campaign=await env.DB.prepare("SELECT id,destination_url,approval_status FROM email_campaigns WHERE id=? AND archived_at IS NULL").bind(id).first();
  if(!campaign||campaign.approval_status!=="approved"||!campaign.destination_url)return response("This campaign link is no longer available.",404);
  let destination;
  try{destination=new URL(campaign.destination_url,"https://phoneya2.pages.dev");}catch{return response("This campaign destination is invalid.",400);}
  if(!["https:","http:"].includes(destination.protocol)||destination.username||destination.password)return response("This campaign destination is invalid.",400);
  const seen=await env.DB.prepare("SELECT id FROM campaign_engagement WHERE campaign_id=? AND visitor_key=? AND event_type='click' LIMIT 1").bind(id,key).first();
  if(!seen){
   await env.DB.prepare("INSERT INTO campaign_engagement(id,campaign_id,event_type,visitor_key,placement,source) VALUES(?,?,'click',?,'email_cta','email')").bind(crypto.randomUUID(),id,key).run();
  }
  const campaignCookie="py2_campaign_touch="+id+"."+key+"; Max-Age=2592000; Path=/api/; HttpOnly; Secure; SameSite=Lax";
  return new Response(null,{status:302,headers:{...HEADERS,location:destination.href,"set-cookie":campaignCookie}});
 }catch(error){
  console.error("Campaign click tracking failed:",String(error?.message||error).slice(0,180));
  return response("This campaign link is temporarily unavailable.",503);
 }
}
