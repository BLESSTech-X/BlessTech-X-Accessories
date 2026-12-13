const SITE="https://phoneya2.pages.dev";
const STORE_SYNC_URL=SITE+"/api/store-notifications?limit=1";
const jsonHeaders={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
const id=()=>crypto.randomUUID();
const clean=(v,n=500)=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,n);
function safeImage(value){const raw=clean(value,800);try{const u=new URL(raw,SITE);return ["https:","http:"].includes(u.protocol)&&!u.username&&!u.password?u.href:"";}catch{return "";}}
async function readJson(path){const response=await fetch(SITE+path,{headers:{"cache-control":"no-cache"}});if(!response.ok)throw new Error("Content source "+path+" returned HTTP "+response.status);return response.json();}
async function syncPublished(db,type,items){
 const baseline=await db.prepare("SELECT content_slug FROM admin_content_snapshots WHERE source_type=? AND content_slug='__baseline__'").bind(type).first();
 const isBaseline=!baseline;
 for(const item of items){
  const slug=clean(item.slug,120);if(!slug)continue;
  const existing=await db.prepare("SELECT content_slug FROM admin_content_snapshots WHERE source_type=? AND content_slug=?").bind(type,slug).first();
  const title=clean(item.title||slug,180),image=safeImage(item.image_url||"");
  if(!existing&&!isBaseline){
   const category=type==="products"?"products":"blog";
   const event=type==="products"?"product_published":"blog_published";
   const destination=type==="products"?"/admin/#/collections/products":"/admin/#/collections/blog_posts";
   const message=type==="products"?"A new product, "+title+", is now in the published catalogue.":"A new PhoneYa2 blog post, "+title+", is now published.";
   await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label,image_url) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id(),"published:"+type+":"+slug,category,event,type==="products"?"New product published":"New blog post published",message,"normal",destination,slug,title,image).run();
  }
  await db.prepare("INSERT OR IGNORE INTO admin_content_snapshots(source_type,content_slug,content_title) VALUES(?,?,?)").bind(type,slug,title).run();
  if(image)await db.prepare("UPDATE admin_notifications SET image_url=? WHERE event_key=? AND (image_url='' OR image_url IS NULL)").bind(image,"published:"+type+":"+slug).run();
 }
 if(isBaseline)await db.prepare("INSERT OR IGNORE INTO admin_content_snapshots(source_type,content_slug,content_title) VALUES(?,'__baseline__','Initial content baseline')").bind(type).run();
}
async function prepareCampaign(db,kind,item){
 const automationKey=kind==="product"?"new_product_announcement":"new_blog_announcement";
 const slug=clean(item.slug,120);if(!slug)return null;
 const sourceKey="auto-new-"+kind+":"+slug;
 const existing=await db.prepare("SELECT id FROM email_campaigns WHERE source_key=?").bind(sourceKey).first();
 if(existing?.id)return existing.id;
 const automation=await db.prepare("SELECT enabled FROM communication_automations WHERE automation_key=?").bind(automationKey).first();
 if(!Number(automation?.enabled))return null;
 const title=clean(item.title||slug,160),image=safeImage(item.image_url||"");
 let subject,body,price=Number(item.price);
 if(kind==="product"){
  subject="Just added: "+title;
  const priceLine=Number.isFinite(price)&&price>0?"\nPrice: ZMW "+price.toFixed(2):"";
  body="Meet "+title+" — newly added to PhoneYa2 Accessories."+priceLine+"\n\nExplore the product: "+SITE+"/product.html?id="+encodeURIComponent(slug)+"\n\nSmart CHOICES. Better CONNECTED 💙";
 }else{
  subject="New PhoneYa2 guide: "+title;
  body=title+"\n\n"+clean(item.excerpt||"A new PhoneYa2 guide is ready. Read the latest tips and product guidance.",700)+"\n\nRead the full guide: "+SITE+"/blog-post.html?slug="+encodeURIComponent(slug)+"\n\nSmart CHOICES. Better CONNECTED 💙";
 }
 await db.prepare("INSERT OR IGNORE INTO email_campaigns(id,created_by,name,subject,body_text,audience,message_type,status,source_key,hero_image_url) VALUES(?,?,?,?,?,'subscribed','marketing','draft',?,?)")
  .bind(id(),"PhoneYa2 Automation",(kind==="product"?"New product: ":"New article: ")+title,subject,body,sourceKey,image).run();
 const campaign=await db.prepare("SELECT id FROM email_campaigns WHERE source_key=?").bind(sourceKey).first();
 if(kind==="product"){
  await db.prepare("INSERT OR IGNORE INTO product_announcement_jobs(id,product_slug,product_title,product_price,status) VALUES(?,?,?,?,'queued')")
   .bind(id(),slug,title,Number.isFinite(price)?price:0).run();
 }
 return campaign?.id||null;
}
async function syncOrders(db){
 const recent=await db.prepare("SELECT id,order_number,customer_name,total_amount_minor,created_at FROM orders WHERE created_at>=strftime('%Y-%m-%dT%H:%M:%fZ','now','-2 hours') ORDER BY created_at DESC LIMIT 100").all();
 for(const order of recent.results||[]){
  const number=clean(order.order_number||order.id,80),customer=clean(order.customer_name||"A customer",100),amount=(Number(order.total_amount_minor||0)/100).toFixed(2);
  await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label) VALUES(?,?,?,?,?,?,?,?,?,?)")
   .bind(id(),"order-created:"+order.id,"orders","order_created","New order received · "+number,number+" was placed by "+customer+" for ZMW "+amount+". Review payment, stock and fulfilment, then update the customer.","high","/admin/command-center.html",order.id,number).run();
 }
 const stale=await db.prepare("SELECT id,order_number,customer_name,created_at FROM orders WHERE status='pending' AND created_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-24 hours') ORDER BY created_at ASC LIMIT 100").all();
 for(const order of stale.results||[]){
  const number=clean(order.order_number||order.id,80),customer=clean(order.customer_name||"Customer",100);
  await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label) VALUES(?,?,?,?,?,?,?,?,?,?)")
   .bind(id(),"order-stale:"+order.id,"orders","order_stale","Pending order needs follow-up · "+number,"Order "+number+" for "+customer+" has remained pending for more than 24 hours. Check payment and contact the customer if needed.","urgent","/admin/command-center.html",order.id,number).run();
 }
}

function escapeEmail(value){return String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
async function runCustomerFollowUps(db,env){
 const setting=await db.prepare("SELECT enabled FROM communication_automations WHERE automation_key='customer_follow_up'").first();
 if(!Number(setting?.enabled))return {enabled:false,queued:0,sent:0,failed:0};
 let queued=0,sent=0,failed=0;
 const delivered=await db.prepare("SELECT id,order_number,customer_name,customer_email,updated_at FROM orders WHERE status='delivered' AND TRIM(COALESCE(customer_email,''))<>'' AND updated_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now','-3 days') ORDER BY updated_at ASC LIMIT 100").all();
 for(const order of delivered.results||[]){
  const scheduled=new Date(new Date(order.updated_at).getTime()+3*86400000).toISOString();
  const result=await db.prepare("INSERT OR IGNORE INTO customer_follow_up_jobs(id,order_id,order_number,customer_email,customer_name,trigger_key,status,scheduled_at) VALUES(?,?,?,?,?,'delivery_check_in','queued',?)")
   .bind(id(),order.id,clean(order.order_number,80),clean(order.customer_email,254).toLowerCase(),clean(order.customer_name,120),scheduled).run();
  queued+=Number(result.meta?.changes||0);
 }
 const jobs=await db.prepare("SELECT * FROM customer_follow_up_jobs WHERE status IN ('queued','failed') AND scheduled_at<=? AND attempt_count<3 ORDER BY scheduled_at ASC LIMIT 20").bind(new Date().toISOString()).all();
 for(const job of jobs.results||[]){
  const current=await db.prepare("SELECT status FROM orders WHERE id=?").bind(job.order_id).first();
  if(!current||current.status!=="delivered"){
   await db.prepare("UPDATE customer_follow_up_jobs SET status='skipped',updated_at=? WHERE id=?").bind(new Date().toISOString(),job.id).run();continue;
  }
  if(!job.customer_email||!env.BREVO_API_KEY||!env.BREVO_FROM_EMAIL){
   await db.prepare("UPDATE customer_follow_up_jobs SET status='failed',attempt_count=attempt_count+1,error_message=?,scheduled_at=?,updated_at=? WHERE id=?")
    .bind(!job.customer_email?"Customer email is missing.":"Brevo email is not configured.",new Date(Date.now()+86400000).toISOString(),new Date().toISOString(),job.id).run();failed++;continue;
  }
  const name=escapeEmail(job.customer_name||"there"),number=escapeEmail(job.order_number||"your order");
  const subject="How was your PhoneYa2 order?";
  const textBody="Hello "+(job.customer_name||"there")+",\n\nWe hope your PhoneYa2 order "+(job.order_number||"") +" arrived safely. How was your experience? If you need any help with your order, simply reply to this email.\n\nThank you for choosing PhoneYa2 Accessories.\nSmart CHOICES. Better CONNECTED 💙";
  const html="<div style='font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#172033;line-height:1.6'><h2 style='color:#15213a'>PhoneYa2 Accessories</h2><p>Hello "+name+",</p><p>We hope your PhoneYa2 order <strong>"+number+"</strong> arrived safely.</p><p>How was your experience? If you need any help with your order, simply reply to this email.</p><p>Thank you for choosing PhoneYa2 Accessories.</p><p><strong>Smart CHOICES. Better CONNECTED 💙</strong></p></div>";
  try{
   const response=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":env.BREVO_API_KEY,"content-type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{name:env.BREVO_FROM_NAME||"PhoneYa2 Accessories",email:env.BREVO_FROM_EMAIL},to:[{email:job.customer_email,name:job.customer_name||""}],replyTo:{email:env.BREVO_FROM_EMAIL,name:env.BREVO_FROM_NAME||"PhoneYa2 Accessories"},subject,htmlContent:html,textContent:textBody})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error("Brevo HTTP "+response.status+": "+clean(data.message||data.code,300));
   const sentAt=new Date().toISOString();
   await db.prepare("UPDATE customer_follow_up_jobs SET status='sent',sent_at=?,provider_message_id=?,attempt_count=attempt_count+1,error_message='',updated_at=? WHERE id=?")
    .bind(sentAt,clean(data.messageId,180),sentAt,job.id).run();
   await db.prepare("INSERT INTO email_activity(id,event_type,source,trigger_source,recipient_email,recipient_name,subject,status,provider,provider_message_id,related_order_number,sent_at,metadata_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id(),"customer_follow_up","automatic","delivery_check_in",job.customer_email,job.customer_name,subject,"sent","brevo",clean(data.messageId,180),job.order_number,sentAt,JSON.stringify({follow_up_job_id:job.id,order_id:job.order_id})).run();
   sent++;
  }catch(error){
   const message=clean(error?.message||error,500),attempt=Number(job.attempt_count||0)+1;
   await db.prepare("UPDATE customer_follow_up_jobs SET status='failed',attempt_count=?,error_message=?,scheduled_at=?,updated_at=? WHERE id=?")
    .bind(attempt,message,new Date(Date.now()+86400000).toISOString(),new Date().toISOString(),job.id).run();
   await db.prepare("INSERT INTO email_activity(id,event_type,source,trigger_source,recipient_email,recipient_name,subject,status,provider,error_message,related_order_number,metadata_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id(),"customer_follow_up","automatic","delivery_check_in",job.customer_email,job.customer_name,subject,"failed","brevo",message,job.order_number,JSON.stringify({follow_up_job_id:job.id,attempt})).run();
   failed++;
  }
 }
 return {enabled:true,queued,sent,failed};
}
async function syncInventory(db,products){
 for(const product of products){
  const slug=clean(product.slug,120),stock=Number(product.stock);if(!slug||!Number.isInteger(stock)||stock<0)continue;
  const previous=await db.prepare("SELECT stock FROM admin_inventory_snapshots WHERE product_slug=?").bind(slug).first();
  if(previous){
   const before=Number(previous.stock);
   if(before>0&&stock===0){
    await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label,image_url) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
     .bind(id(),"stock-out:"+slug+":"+stock+":"+new Date().toISOString(),"inventory","out_of_stock",clean(product.title||slug,150)+" is out of stock","Stock has reached zero. Review the listing, check supplier availability and prepare a replenishment decision.","high","/admin/#/collections/products",slug,clean(product.title||slug,150),safeImage(product.image||product.image_url)).run();
   }else if(before===0&&stock>0){
    await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label,image_url) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
     .bind(id(),"stock-restocked:"+slug+":"+stock+":"+new Date().toISOString(),"inventory","back_in_stock",clean(product.title||slug,150)+" is back in stock","Stock has increased from zero to "+stock+" units. Verify the quantity and consider featuring the product again.","normal","/admin/#/collections/products",slug,clean(product.title||slug,150),safeImage(product.image||product.image_url)).run();
   }else if(before>3&&stock>0&&stock<=3){
    await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label,image_url) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
     .bind(id(),"stock-low:"+slug+":"+stock+":"+new Date().toISOString(),"inventory","low_stock",clean(product.title||slug,150)+" is running low","Only "+stock+" unit"+(stock===1?"":"s")+" remain. Verify the physical count and review replenishment before promoting this product.","high","/admin/#/collections/products",slug,clean(product.title||slug,150),safeImage(product.image||product.image_url)).run();
   }
  }
  await db.prepare("INSERT INTO admin_inventory_snapshots(product_slug,product_title,stock,updated_at) VALUES(?,?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(product_slug) DO UPDATE SET product_title=excluded.product_title,stock=excluded.stock,updated_at=excluded.updated_at")
   .bind(slug,clean(product.title||slug,180),stock).run();
 }
}
async function prepareWork(db,products,posts){
 const productMap=new Map(products.map(p=>[String(p.slug),p]));
 const blogMap=new Map(posts.map(p=>[String(p.slug),p]));
 const events=await db.prepare("SELECT event_key,category,event_type,title,message,image_url,destination,priority,related_id,related_label FROM admin_notifications WHERE is_read=0 OR event_type IN ('product_published','blog_published') ORDER BY created_at DESC LIMIT 200").all();
 for(const event of events.results||[]){
  const product=event.event_type==="product_published"?productMap.get(event.related_id):null;
  const post=event.event_type==="blog_published"?blogMap.get(event.related_id):null;
  let campaignId=null,sourceKey="notification:"+event.event_key,category=event.category||"operations",title=event.title||"Business activity",message=event.message||"A business event needs your attention.",actionUrl=event.destination||"/admin/communications.html",priority=event.priority||"normal",image=event.image_url||"";
  if(product){
   campaignId=await prepareCampaign(db,"product",{...product,slug:event.related_id,image_url:product.image||product.image_url});
   sourceKey="product-published:"+event.related_id;category="products";title="New product: "+clean(product.title||event.related_id,150);
   message=campaignId?"A newsletter draft has been created and saved for your review. Check its image, wording and audience before sending.":"The product is published. No email draft was created because the product-announcement automation is disabled or could not be verified. Enable it or prepare a campaign manually.";
   actionUrl=campaignId?"/admin/campaigns.html?campaign="+encodeURIComponent(campaignId):"/admin/communications.html";
   priority="high";image=product.image||product.image_url||image;
  }else if(post){
   campaignId=await prepareCampaign(db,"blog",{...post,slug:event.related_id,image_url:post.image||post.featured_image||post.cover_image});
   sourceKey="blog-published:"+event.related_id;category="blog";title="New article: "+clean(post.title||event.related_id,150);
   message=campaignId?"A newsletter draft has been created and saved for your review. Check its image, wording and audience before sending.":"The article is published. No email draft was created because the article-announcement automation is disabled or could not be verified. Enable it or prepare a campaign manually.";
   actionUrl=campaignId?"/admin/campaigns.html?campaign="+encodeURIComponent(campaignId):"/admin/communications.html";
   image=post.image||post.featured_image||post.cover_image||image;
  }
  const relatedId=campaignId||event.related_id||"";
  await db.prepare("INSERT OR IGNORE INTO admin_work_items(id,source_key,category,title,message,image_url,destination,action_url,priority,related_id) VALUES(?,?,?,?,?,?,?,?,?,?)")
   .bind(id(),sourceKey,category,clean(title,180),clean(message,600),safeImage(image),clean(event.destination||"/admin/command-center.html",500),clean(actionUrl,500),priority,clean(relatedId,120)).run();
 }
}

async function runCheckoutReminders(db,env){
 const setting=await db.prepare("SELECT enabled FROM communication_automations WHERE automation_key='checkout_reminder'").first();
 if(!Number(setting?.enabled))return {enabled:false,sent:0,cancelled:0,failed:0};
 const due=await db.prepare("SELECT * FROM checkout_reminders WHERE status='pending' AND scheduled_at<=? ORDER BY scheduled_at ASC LIMIT 20").bind(new Date().toISOString()).all();
 let sent=0,cancelled=0,failed=0;
 for(const reminder of due.results||[]){
  const existingOrder=await db.prepare("SELECT order_number FROM orders WHERE customer_email=? COLLATE NOCASE AND created_at>=? LIMIT 1").bind(reminder.email,reminder.created_at).first();
  if(existingOrder){
   await db.prepare("UPDATE checkout_reminders SET status='cancelled',updated_at=? WHERE id=? AND status='pending'").bind(new Date().toISOString(),reminder.id).run();
   cancelled++;continue;
  }
  const claim=await db.prepare("UPDATE checkout_reminders SET status='sending',updated_at=? WHERE id=? AND status='pending'").bind(new Date().toISOString(),reminder.id).run();
  if(!Number(claim.meta?.changes||0))continue;
  if(!env.BREVO_API_KEY||!env.BREVO_FROM_EMAIL){
   await db.prepare("UPDATE checkout_reminders SET status='failed',attempt_count=attempt_count+1,error_message=?,updated_at=? WHERE id=?").bind("Brevo email is not configured.",new Date().toISOString(),reminder.id).run();
   failed++;continue;
  }
  let items=[];try{items=JSON.parse(reminder.items_json||"[]");if(!Array.isArray(items))items=[];}catch{items=[];}
  const safeItems=items.filter(item=>item&&/^[a-z0-9][a-z0-9_-]{0,119}$/i.test(String(item.slug||""))).slice(0,30);
  const name=escapeEmail(reminder.customer_name||"there");
  const rows=safeItems.map(item=>"<li style='margin:8px 0'>"+escapeEmail(item.title||item.slug)+" × "+Math.max(1,Math.min(99,Number(item.quantity)||1))+"</li>").join("");
  const subject="Your PhoneYa2 checkout reminder";
  const html="<div style='font-family:Arial,sans-serif;max-width:620px;margin:auto;color:#172033;line-height:1.6'><h2 style='color:#15213a'>PhoneYa2 Accessories</h2><p>Hello "+name+",</p><p>You asked us to remind you about the items you were viewing. Your order has not been placed yet.</p>"+(rows?"<ul>"+rows+"</ul>":"")+"<p><a href='"+SITE+"/shop.html' style='display:inline-block;background:#ff6000;color:white;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:bold'>Return to PhoneYa2</a></p><p>If you have already ordered, please ignore this message. This is the one reminder you requested, not a marketing subscription.</p><p>Smart CHOICES. Better CONNECTED 💙</p></div>";
  const textBody="Hello "+(reminder.customer_name||"there")+",\n\nYou asked us to remind you about the items you were viewing. Your order has not been placed yet.\n"+safeItems.map(item=>"- "+String(item.title||item.slug)+" x "+Number(item.quantity||1)).join("\n")+"\n\nReturn to PhoneYa2: "+SITE+"/shop.html\n\nThis is the one reminder you requested, not a marketing subscription.";
  try{
   const response=await fetch("https://api.brevo.com/v3/smtp/email",{method:"POST",headers:{"api-key":env.BREVO_API_KEY,"content-type":"application/json","accept":"application/json"},body:JSON.stringify({sender:{name:env.BREVO_FROM_NAME||"PhoneYa2 Accessories",email:env.BREVO_FROM_EMAIL},to:[{email:reminder.email,name:reminder.customer_name||""}],replyTo:{email:env.BREVO_FROM_EMAIL,name:env.BREVO_FROM_NAME||"PhoneYa2 Accessories"},subject,htmlContent:html,textContent:textBody})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error("Brevo HTTP "+response.status+": "+clean(data.message||data.code,240));
   const sentAt=new Date().toISOString();
   await db.prepare("UPDATE checkout_reminders SET status='sent',sent_at=?,attempt_count=attempt_count+1,error_message='',updated_at=? WHERE id=?").bind(sentAt,sentAt,reminder.id).run();
   await db.prepare("INSERT INTO email_activity(id,event_type,source,trigger_source,recipient_email,recipient_name,subject,status,provider,provider_message_id,sent_at,metadata_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id(),"checkout_reminder","automatic","customer_requested_checkout_reminder",reminder.email,reminder.customer_name,subject,"sent","brevo",clean(data.messageId,180),sentAt,JSON.stringify({checkout_reminder_id:reminder.id})).run();
   sent++;
  }catch(error){
   const message=clean(error?.message||error,500),now=new Date().toISOString();
   await db.prepare("UPDATE checkout_reminders SET status='failed',attempt_count=attempt_count+1,error_message=?,updated_at=? WHERE id=?").bind(message,now,reminder.id).run();
   try{await db.prepare("INSERT OR IGNORE INTO admin_notifications(id,event_key,category,event_type,title,message,priority,destination,related_id,related_label) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id(),"checkout-reminder-failed:"+reminder.id,"communications","checkout_reminder_failed","Checkout reminder email failed","A customer-requested checkout reminder could not be sent. Check Brevo and the email activity log.","normal","/admin/communications.html",reminder.id,reminder.email).run();}catch{}
   failed++;
  }
 }
 return {enabled:true,sent,cancelled,failed};
}
async function runSync(env){
 if(!env.DB)throw new Error("D1 binding DB is missing from the notification scheduler.");
 const response=await fetch(STORE_SYNC_URL,{headers:{"cache-control":"no-store","user-agent":"PhoneYa2-Notification-Scheduler/2.0"}});
 if(!response.ok)throw new Error("Store notification sync returned HTTP "+response.status);
 const storeResult=await response.json();if(!storeResult||storeResult.ok!==true)throw new Error("Store notification sync did not confirm success");
 const [slugs,catalog,blog]=await Promise.all([readJson("/content/products/index.json"),readJson("/content/products/catalog.json"),readJson("/content/blog/index.json")]);
 if(!Array.isArray(slugs)||!Array.isArray(catalog)||!Array.isArray(blog))throw new Error("Published content indexes have an invalid shape.");
 const productMap=new Map(catalog.filter(p=>p&&p.slug).map(p=>[String(p.slug),p]));
 const products=slugs.map(slug=>productMap.get(String(slug))).filter(Boolean);
 const posts=blog.filter(p=>p&&p.publish===true&&p.slug);
 await syncPublished(env.DB,"products",products.map(p=>({slug:p.slug,title:p.title,image_url:p.image||p.image_url})));
 await syncPublished(env.DB,"blog",posts.map(p=>({slug:p.slug,title:p.title,image_url:p.image||p.featured_image||p.cover_image})));
 await syncInventory(env.DB,products);
 await syncOrders(env.DB);
 await prepareWork(env.DB,products,posts);
 let customerFollowUps={enabled:false,queued:0,sent:0,failed:0};
 try{customerFollowUps=await runCustomerFollowUps(env.DB,env);}catch(error){console.warn("Customer follow-up automation unavailable (check D1 migration 0037):",clean(error?.message||error,240));}
 let checkoutReminders={enabled:false,sent:0,cancelled:0,failed:0};
 try{checkoutReminders=await runCheckoutReminders(env.DB,env);}catch(error){console.warn("Checkout reminder automation unavailable (check D1 migration 0038):",clean(error?.message||error,240));}
 return {ok:true,generated_at:new Date().toISOString(),products:products.length,articles:posts.length,store_notifications:storeResult.notifications?.length||0,customer_follow_ups:customerFollowUps,checkout_reminders:checkoutReminders};
}
async function recordWorkerHealth(env,workerKey,workerName,schedule,fields){
 try{
  if(!env.DB)return;
  const now=new Date().toISOString();
  if(fields.status==="running"){
   await env.DB.prepare("INSERT INTO worker_health(worker_key,worker_name,schedule,status,last_started_at,total_runs,updated_at) VALUES(?,?,?,'running',?,1,?) ON CONFLICT(worker_key) DO UPDATE SET worker_name=excluded.worker_name,schedule=excluded.schedule,status='running',last_started_at=excluded.last_started_at,total_runs=worker_health.total_runs+1,updated_at=excluded.updated_at")
    .bind(workerKey,workerName,schedule,now,now).run();
  }else if(fields.status==="success"){
   await env.DB.prepare("UPDATE worker_health SET status='success',last_success_at=?,last_duration_ms=?,last_error=NULL,updated_at=? WHERE worker_key=?")
    .bind(now,fields.duration,now,workerKey).run();
  }else if(fields.status==="failed"){
   await env.DB.prepare("UPDATE worker_health SET status='failed',last_failure_at=?,last_duration_ms=?,last_error=?,failed_runs=failed_runs+1,updated_at=? WHERE worker_key=?")
    .bind(now,fields.duration,String(fields.error||"Worker execution failed").replace(/[\u0000-\u001f\u007f]/g," ").slice(0,700),now,workerKey).run();
  }
 }catch(error){console.warn("Worker health telemetry could not be saved:",String(error?.message||error).slice(0,200));}
}
async function monitoredWorkerRun(env,workerKey,workerName,schedule,task){
 const started=Date.now();
 await recordWorkerHealth(env,workerKey,workerName,schedule,{status:"running"});
 try{
  const result=await task();
  await recordWorkerHealth(env,workerKey,workerName,schedule,{status:"success",duration:Date.now()-started});
  return result;
 }catch(error){
  await recordWorkerHealth(env,workerKey,workerName,schedule,{status:"failed",duration:Date.now()-started,error:error?.stack||error?.message||error});
  throw error;
 }
}
export default {
 async scheduled(controller,env,ctx){ctx.waitUntil(monitoredWorkerRun(env,"notification-scheduler","PhoneYa2 Notification Scheduler","Every 15 minutes",()=>runSync(env)).then(result=>console.log("PhoneYa2 automation cycle completed:",JSON.stringify(result))).catch(error=>console.error("PhoneYa2 automation cycle failed:",String(error?.stack||error).slice(0,500))));},
 async fetch(){return new Response("PhoneYa2 scheduled automation worker is active.",{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});}
};