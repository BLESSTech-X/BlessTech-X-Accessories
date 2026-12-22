/* PhoneYa2 Customer Desk — retention segments built from existing D1 order records. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 let mounted=false,query='',segment='all',allOrders=null,customerAccounts=[],loadError='';
 const DAY=86400000,now=()=>Date.now();
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>'ZMW '+Number(v||0).toLocaleString('en-ZM',{minimumFractionDigits:2,maximumFractionDigits:2});
 function records(){
  const orders=allOrders||window.PY2_GET_ORDERS?.()||[],map=new Map();
  for(const order of orders){
   const email=String(order.customer_email||'').trim().toLowerCase(),phone=String(order.customer_phone||'').trim(),name=String(order.customer_name||'').trim();
   const key=email||phone||name.toLowerCase();if(!key)continue;
   if(!map.has(key))map.set(key,{key,name:name||'Customer',email,phone,orders:[],activeOrders:[],value:0,lastOrder:null,firstOrder:null,lastContact:null,productStats:new Map()});
   const c=map.get(key);c.orders.push(order);
   const date=new Date(order.created_at||0);if(!Number.isNaN(date.getTime())&&(!c.lastContact||date>c.lastContact))c.lastContact=date;
   if(order.status!=='cancelled'){
    c.activeOrders.push(order);c.value+=Number(order.total_amount||0);
    if(!Number.isNaN(date.getTime())){if(!c.firstOrder||date<c.firstOrder)c.firstOrder=date;if(!c.lastOrder||date>c.lastOrder){c.lastOrder=date;c.latestStatus=order.status||'—';}}
    for(const item of (Array.isArray(order.order_items)?order.order_items:[])){const slug=String(item.product_slug||item.product_name||'').trim();if(!slug)continue;const stat=c.productStats.get(slug)||{name:String(item.product_name||slug),quantity:0,value:0};stat.quantity+=Math.max(0,Number(item.quantity||0));stat.value+=Number(item.line_total||0);c.productStats.set(slug,stat);}
   }
   if(!c.name&&name)c.name=name;
  }
  // Registered customers appear even when they have not placed an order.
  for(const account of customerAccounts){
   const email=String(account.email||'').trim().toLowerCase(),phone=String(account.phone||'').trim(),name=String(account.display_name||'').trim();
   const key=email||phone||name.toLowerCase();if(!key)continue;
   if(!map.has(key))map.set(key,{key,name:name||'Customer',email,phone,orders:[],activeOrders:[],value:0,lastOrder:null,firstOrder:null,lastContact:account.created_at?new Date(account.created_at):null,productStats:new Map(),accountId:account.id,accountStatus:account.status,registeredAt:account.created_at});
   else{const c=map.get(key);c.accountId=account.id;c.accountStatus=account.status;c.registeredAt=account.created_at;if(!c.email)c.email=email;if(!c.phone)c.phone=phone;if(!c.name||c.name==='Customer')c.name=name||c.name;}
  }
  const time=now();
  return [...map.values()].map(c=>{
   const age=c.lastOrder?Math.max(0,Math.floor((time-c.lastOrder.getTime())/DAY)):null;
   c.daysSinceLastOrder=age;c.averageOrderValue=c.activeOrders.length?c.value/c.activeOrders.length:0;c.purchaseSpanDays=c.firstOrder&&c.lastOrder?Math.max(0,Math.floor((c.lastOrder-c.firstOrder)/DAY)):0;c.topProducts=[...c.productStats.values()].sort((a,b)=>b.quantity-a.quantity||b.value-a.value).slice(0,2);
   c.segment=c.activeOrders.length>=2?'repeat':age!==null&&age>=45?'at-risk':c.activeOrders.length===1&&age!==null&&age<=30?'new':'all';
   c.noContact=!c.email&&!c.phone;
   return c;
  }).sort((a,b)=>(b.lastOrder?.getTime()||b.lastContact?.getTime()||0)-(a.lastOrder?.getTime()||a.lastContact?.getTime()||0));
 }
 function matches(c){
  if(query&&!([c.name,c.email,c.phone].join(' ').toLowerCase().includes(query)))return false;
  if(segment==='repeat')return c.activeOrders.length>=2;
  if(segment==='at-risk')return c.daysSinceLastOrder!==null&&c.daysSinceLastOrder>=45;
  if(segment==='new')return c.activeOrders.length===1&&c.daysSinceLastOrder!==null&&c.daysSinceLastOrder<=30;
  if(segment==='no-contact')return c.noContact;
  return true;
 }
 function contactLinks(c){
  const digits=c.phone.replace(/\D/g,'');
  const wa=digits?'<a class="cs-action" target="_blank" rel="noopener" href="https://wa.me/'+encodeURIComponent(digits)+'">WhatsApp</a>':'';
  const mail=c.email?'<a class="cs-action" href="mailto:'+encodeURIComponent(c.email)+'">Email</a>':'';
  return wa+mail||'<span class="cs-muted">No contact details</span>';
 }
 function render(){
  const all=records(),orders=allOrders||window.PY2_GET_ORDERS?.()||[],filtered=all.filter(matches);
  const value=orders.filter(o=>o.status!=='cancelled').reduce((n,o)=>n+Number(o.total_amount||0),0);
  const counts={all:all.length,repeat:all.filter(c=>c.activeOrders.length>=2).length,atRisk:all.filter(c=>c.daysSinceLastOrder!==null&&c.daysSinceLastOrder>=45).length,new:all.filter(c=>c.activeOrders.length===1&&c.daysSinceLastOrder!==null&&c.daysSinceLastOrder<=30).length,noContact:all.filter(c=>c.noContact).length};
  $('customer-total').textContent=all.length.toLocaleString();$('customer-orders').textContent=orders.length.toLocaleString();$('customer-value').textContent=money(value);
  $('customer-results').textContent=filtered.length+' of '+all.length+' customers'+(loadError?' · Showing last available records':'');const loadState=$('customer-load-state');if(loadState){loadState.textContent=loadError?'Could not load the complete customer history: '+loadError:'All recorded order pages loaded · '+orders.length.toLocaleString()+' orders';loadState.dataset.state=loadError?'error':'ready';}
  $('customer-segments').innerHTML=[
   ['all','All customers',counts.all],['repeat','Repeat customers',counts.repeat],['at-risk','Needs re-engagement',counts.atRisk],['new','New customers',counts.new],['no-contact','Missing contact details',counts.noContact]
  ].map(([key,label,count])=>'<button type="button" class="cs-segment '+(segment===key?'active':'')+'" data-segment="'+key+'" aria-pressed="'+(segment===key)+'"><span>'+label+'</span><b>'+count+'</b></button>').join('');
  const rows=filtered.map(c=>{
   const last=c.lastOrder?c.lastOrder.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'No completed order';const first=c.firstOrder?c.firstOrder.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—';const favourites=c.topProducts.length?c.topProducts.map(p=>esc(p.name)+' ×'+p.quantity).join('<br>'):'—';
   const age=c.daysSinceLastOrder===null?'—':c.daysSinceLastOrder+'d ago';
   return '<tr><td><strong>'+esc(c.name)+'</strong><small>'+esc(c.email||'No email recorded')+'</small></td><td>'+esc(c.phone||'—')+'</td><td>'+c.activeOrders.length+' <small>non-cancelled</small></td><td>'+money(c.averageOrderValue)+'</td><td><strong>'+money(c.value)+'</strong></td><td>'+esc(first)+'<small>'+c.purchaseSpanDays+' days between first/last</small></td><td>'+esc(last)+'<small>'+age+'</small></td><td>'+favourites+'</td><td><span class="cs-status">'+esc(c.latestStatus||'No active order')+'</span></td><td><div class="cs-actions">'+contactLinks(c)+'</div></td></tr>';
  });
  $('customer-table-body').innerHTML=rows.length?rows.join(''):'<tr><td colspan="10" class="cs-empty">No customers match this segment.</td></tr>';
  const priorities=all.map(c=>{
   if(c.daysSinceLastOrder!==null&&c.daysSinceLastOrder>=45)return {...c,priority:0,reason:'No non-cancelled order for '+c.daysSinceLastOrder+' days.',action:'Review a personal re-engagement message.'};
   if(c.activeOrders.length===1&&c.daysSinceLastOrder!==null&&c.daysSinceLastOrder<=30)return {...c,priority:1,reason:'First recorded purchase was recent.',action:'Follow up on the experience and offer help.'};
   if(c.activeOrders.length>=2)return {...c,priority:2,reason:c.activeOrders.length+' non-cancelled orders recorded.',action:'Thank this repeat customer and build loyalty.'};
   return null;
  }).filter(c=>c&& (c.email||c.phone)).sort((a,b)=>a.priority-b.priority||(b.value-a.value)).slice(0,6);
  const rec=$('customer-recommendations');
  if(rec)rec.innerHTML=priorities.length?priorities.map(c=>'<article class="cs-recommendation"><div><strong>'+esc(c.name)+'</strong><span class="cs-rec-tag">'+(c.priority===0?'RE-ENGAGE':c.priority===1?'NEW CUSTOMER':'REPEAT BUYER')+'</span><p>'+esc(c.reason)+'</p><small>'+esc(c.action)+'</small></div><div class="cs-actions">'+contactLinks(c)+'</div></article>').join(''):'<div class="cs-empty">No follow-up recommendations yet. More customer activity will create useful next actions.</div>';
  $('customer-mobile-list').innerHTML=filtered.length?filtered.map(c=>{const first=c.firstOrder?c.firstOrder.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'—';return '<article class="cs-customer-card"><div><strong>'+esc(c.name)+'</strong><small>'+esc(c.email||'No email recorded')+'</small><small>'+esc(c.phone||'No phone recorded')+'</small></div><div class="cs-card-metrics"><span><b>'+c.activeOrders.length+'</b> non-cancelled orders</span><span><b>'+money(c.averageOrderValue)+'</b> average order</span><span><b>'+money(c.value)+'</b> recorded order value</span><span><b>'+(c.daysSinceLastOrder===null?'—':c.daysSinceLastOrder+' days')+'</b> since last order</span><span><b>'+esc(c.topProducts.map(p=>p.name+' ×'+p.quantity).join(', ')||'—')+'</b> top products</span><span><b>'+esc(first)+'</b> first order</span></div><div class="cs-actions">'+contactLinks(c)+'</div></article>';}).join(''):'<div class="cs-empty">No customers match this segment.</div>';
  $('customer-segments').querySelectorAll('[data-segment]').forEach(b=>b.addEventListener('click',()=>{segment=b.dataset.segment;render();}));
 }
 function exportCsv(){
  const rows=records().filter(matches),cols=['name','email','phone','order_count','average_order_value_zmw','recorded_order_value_zmw','first_order','last_order','days_since_last_order','top_products','latest_status'];
  const quote=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const csv=[cols.map(quote).join(','),...rows.map(c=>[c.name,c.email,c.phone,c.activeOrders.length,c.averageOrderValue,c.value,c.firstOrder?.toISOString()||'',c.lastOrder?.toISOString()||'',c.daysSinceLastOrder??'',c.topProducts.map(p=>p.name+' x'+p.quantity).join('; '),c.latestStatus||''].map(quote).join(','))].join('\r\n');
  const url=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='phoneya2-customer-segment-'+segment+'-'+new Date().toISOString().slice(0,10)+'.csv';a.click();URL.revokeObjectURL(url);
 }
 function mount(){
  if(mounted)return;const nav=$('workspace-nav'),host=$('workspace-views');if(!nav||!host)return;
  const style=document.createElement('style');style.textContent='.cs-segments{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.cs-segment{display:flex;align-items:center;gap:9px;border:1px solid #e2e7f0;background:#fff;border-radius:10px;padding:9px 12px;color:#354052;font-size:12px;font-weight:750;cursor:pointer}.cs-segment b{background:#f0f3f8;border-radius:7px;padding:3px 7px}.cs-segment.active{border-color:#ff6500;background:#fff7f1;color:#a94300}.cs-segment.active b{background:#ffe5d4}.cs-actions{display:flex;gap:6px;flex-wrap:wrap}.cs-action{display:inline-block;padding:6px 9px;border-radius:7px;background:#f1f5fb;color:#234a7a;font-size:11px;font-weight:800;text-decoration:none}.cs-muted{font-size:11px;color:#8992a2}.cs-table{min-width:980px}.cs-note{font-size:11px;color:#758094;line-height:1.55}.cs-customer-card .cs-actions{margin-top:10px}.cs-recommendations{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:10px 0 18px}.cs-recommendation{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:13px;border:1px solid #e3e9f2;border-radius:11px;background:#fff}.cs-recommendation strong{display:block;font-size:12px}.cs-recommendation p{margin:5px 0 3px;font-size:11px;color:#596579}.cs-recommendation small{font-size:10px;color:#788397}.cs-rec-tag{display:inline-block;margin:6px 0 0;padding:3px 6px;border-radius:5px;background:#eef4ff;color:#285db2;font-size:9px;font-weight:900;letter-spacing:.4px}@media(max-width:650px){.cs-recommendations{grid-template-columns:1fr}.cs-recommendation{flex-direction:column}}';document.head.append(style);
  const tab=document.createElement('button');tab.type='button';tab.className='workspace-tab';tab.id='tab-customers';tab.setAttribute('role','tab');tab.setAttribute('aria-selected','false');tab.textContent='Customers';
  const panel=document.createElement('section');panel.className='workspace-view';panel.id='view-customers';panel.setAttribute('role','tabpanel');panel.hidden=true;
  panel.innerHTML='<div class="cs-head"><div><div class="ss-kicker">CUSTOMER RELATIONSHIPS</div><h2>Customer Retention</h2><p>Find repeat buyers, new customers and people who may need a follow-up.</p></div><div class="cs-actions"><button class="btn" id="customer-refresh" type="button">Refresh records</button><button class="btn" id="customer-export" type="button">Export segment</button></div></div><div class="cs-stats"><div><small>Customers identified</small><strong id="customer-total">—</strong></div><div><small>Recorded orders</small><strong id="customer-orders">—</strong></div><div><small>Non-cancelled order value</small><strong id="customer-value">—</strong></div></div><div id="customer-load-state" class="cs-note" role="status" aria-live="polite">Loading complete customer history…</div><h3>Recommended follow-ups</h3><p class="cs-note">Suggested next actions based on order history. Contact is manual; only send promotional messages where the customer has consented.</p><div id="customer-recommendations" class="cs-recommendations"></div><div id="customer-segments" class="cs-segments" aria-label="Customer segments"></div><div class="cs-toolbar"><input id="customer-search" type="search" placeholder="Search name, email or phone" aria-label="Search customers"><span id="customer-results">—</span></div><div class="cs-table-wrap"><table class="cs-table"><thead><tr><th>Customer</th><th>Phone</th><th>Orders</th><th>Avg. order</th><th>Order value</th><th>First order</th><th>Last order</th><th>Top products</th><th>Latest status</th><th>Contact</th></tr></thead><tbody id="customer-table-body"></tbody></table></div><div id="customer-mobile-list" class="cs-mobile-list"></div><p class="cs-note">Segments use non-cancelled order records, not confirmed payments or verified profit. “Needs re-engagement” means no non-cancelled order in at least 45 days. WhatsApp and email links are manual contact shortcuts. Marketing messages must only be sent to customers with the appropriate consent; placing an order does not subscribe someone to promotions.</p>';
  host.append(panel);const seasonal=$('tab-seasonal-studio');if(seasonal)nav.insertBefore(tab,seasonal);else nav.append(tab);
  function activate(){nav.querySelectorAll('[role=tab]').forEach(b=>{b.setAttribute('aria-selected',String(b===tab));b.tabIndex=b===tab?0:-1;});host.querySelectorAll('[role=tabpanel]').forEach(p=>p.hidden=p!==panel);panel.hidden=false;render();}
  tab.addEventListener('click',activate);$('customer-search').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();render();});$('customer-export').addEventListener('click',exportCsv);
  $('customer-refresh').addEventListener('click',refreshAllOrders);
  mounted=true;
 }
 async function refreshAllOrders(){
  const button=$('customer-refresh'),state=$('customer-load-state');
  if(button)button.disabled=true;
  if(state){state.textContent='Loading all recorded orders from the secure Order Desk…';state.dataset.state='loading';}
  loadError='';
  try{
   const collected=[],pageSize=200;let offset=0,hasMore=true;
   while(hasMore){
    const response=await fetch('/api/orders?admin=1&summary=1&offset='+offset,{method:'GET',credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'}});
    let payload={};try{payload=await response.json();}catch{}
    if(!response.ok)throw new Error(payload.error||('Order history request failed ('+response.status+').'));
    const batch=Array.isArray(payload.orders)?payload.orders:[];
    collected.push(...batch);
    hasMore=payload.has_more===true&&batch.length>0;
    offset=Number.isFinite(Number(payload.next_offset))?Number(payload.next_offset):offset+pageSize;
    if(offset>1000000)throw new Error('The order history is larger than the supported retrieval range.');
   }
   allOrders=collected;
   const accountResponse=await fetch('/api/orders?admin=1&customers=1',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'}});
   let accountPayload={};try{accountPayload=await accountResponse.json();}catch{}
   if(!accountResponse.ok)throw new Error(accountPayload.error||('Customer account request failed ('+accountResponse.status+').'));
   customerAccounts=Array.isArray(accountPayload.customers)?accountPayload.customers:[];
  }catch(error){
   loadError=String(error?.message||error||'Unknown loading error');
   if(!Array.isArray(allOrders))allOrders=window.PY2_GET_ORDERS?.()||[];
  }finally{
   render();
   if(button)button.disabled=false;
  }
 }
 function init(){mount();if(mounted)refreshAllOrders();}
 window.addEventListener('py2-admin-ready',init);if(window.PY2_SEASONAL_AUTH_TOKEN)init();
})();