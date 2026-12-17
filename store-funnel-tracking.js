/* PhoneYa2 first-party, privacy-minimal storefront funnel events. No customer contact details are sent. */
(function(){
  "use strict";
  const VISITOR_KEY="py2_store_visitor_v1";
  function visitorId(){
    try{
      let id=localStorage.getItem(VISITOR_KEY)||"";
      if(!/^[a-f0-9-]{20,80}$/i.test(id)){
        id=typeof crypto!=="undefined"&&crypto.randomUUID?crypto.randomUUID():(Date.now().toString(16)+"-"+Math.random().toString(16).slice(2)+"-"+Math.random().toString(16).slice(2));
        localStorage.setItem(VISITOR_KEY,id);
      }
      return id;
    }catch(_){return "";}
  }
  function track(eventType,details){
    const allowed=new Set(["product_view","search","checkout_start","purchase"]);
    if(!allowed.has(eventType))return Promise.resolve(false);
    const visitor=visitorId();if(!visitor)return Promise.resolve(false);
    const d=details&&typeof details==="object"?details:{};
    const body={
      action:"event",visitor_id:visitor,event_type:eventType,
      event_key:visitor+":"+eventType+":"+(String(d.event_key||"").slice(0,80)||((Date.now().toString(36))+"-"+Math.random().toString(36).slice(2,9))),
      slug:String(d.slug||"").slice(0,120),query:String(d.query||"").trim().slice(0,100),
      quantity:Math.max(0,Math.min(99,Math.floor(Number(d.quantity)||0))),
      value_minor:Math.max(0,Math.min(100000000,Math.round(Number(d.value_minor)||0))),
      item_count:Math.max(0,Math.min(99,Math.floor(Number(d.item_count)||0))),
      order_number:String(d.order_number||"").slice(0,60),path:location.pathname.slice(0,180)
    };
    try{return fetch("/api/store-notifications",{method:"POST",headers:{"content-type":"application/json","accept":"application/json"},credentials:"same-origin",keepalive:true,body:JSON.stringify(body)}).then(r=>r.ok).catch(()=>false);}
    catch(_){return Promise.resolve(false);}
  }
  window.PhoneYa2Funnel=Object.freeze({track,visitorId});
})();
