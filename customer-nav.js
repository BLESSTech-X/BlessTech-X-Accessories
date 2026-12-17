(function(){
"use strict";

const DRAWER_PARAM = "drawer";
const DRAWER_VALUE = "1";
let customerDrawer = null;
let previousScrollY = 0;
let previousBodyOverflow = "";
let activeTrigger = null;
let customerIsSignedIn = false;

function installCustomerNavigationStyles(){
 if(document.getElementById("py2-customer-navigation-styles"))return;
 const style=document.createElement("style");
 style.id="py2-customer-navigation-styles";
 style.textContent=`
  /* The same bottom navigation is available on phones and desktop. */
  [data-customer-nav-desktop]{display:none!important}
  .top-header-inner [data-customer-nav-desktop],
  .top-inner [data-customer-nav-desktop]{display:none!important}
  @media(min-width:769px){
   /* The desktop bar is 76px tall: reserve only its actual height. */
   body{padding-bottom:76px!important}
   body>.bottom-nav,
   body>nav.bottom-nav{
    position:fixed!important;left:0!important;right:0!important;bottom:0!important;top:auto!important;
    z-index:10000!important;display:flex!important;align-items:center!important;justify-content:center!important;
    gap:clamp(12px,3vw,42px)!important;width:100%!important;height:76px!important;min-height:76px!important;
    box-sizing:border-box!important;padding:8px 24px!important;margin:0!important;
    border-top:1px solid #dbe6f4!important;background:rgba(255,255,255,.97)!important;
    box-shadow:0 -8px 28px rgba(15,35,70,.10)!important;
    -webkit-backdrop-filter:blur(16px)!important;backdrop-filter:blur(16px)!important;
   }
   body>.bottom-nav .bnav-item,
   body>nav.bottom-nav .bnav-item{
    display:flex!important;flex:0 1 150px!important;align-items:center!important;justify-content:center!important;
    flex-direction:row!important;gap:10px!important;min-width:100px!important;max-width:180px!important;
    min-height:48px!important;height:48px!important;padding:0 18px!important;margin:0!important;
    border:1px solid transparent!important;border-radius:13px!important;background:transparent!important;
    color:#34445d!important;text-decoration:none!important;font:750 13px/1.2 system-ui,sans-serif!important;
    white-space:nowrap!important;transition:background .18s ease,color .18s ease,transform .18s ease!important;
   }
   body>.bottom-nav .bnav-item i,
   body>nav.bottom-nav .bnav-item i{display:inline-block!important;font-size:17px!important;line-height:1!important}
   body>.bottom-nav .bnav-item span,
   body>nav.bottom-nav .bnav-item span{display:inline!important;max-width:none!important;overflow:visible!important}
   body>.bottom-nav .bnav-item.active,
   body>nav.bottom-nav .bnav-item.active{
    color:#1267d8!important;background:#eaf3ff!important;border-color:#c9e0ff!important;
    font-weight:900!important;
   }
   body>.bottom-nav .bnav-item:hover,
   body>nav.bottom-nav .bnav-item:hover{color:#1267d8!important;background:#f0f6ff!important;transform:translateY(-1px)!important}
   body>.bottom-nav .bnav-item[data-customer-nav],
   body>nav.bottom-nav .bnav-item[data-customer-nav]{
    min-width:112px!important;padding:0 18px!important;border:1px solid #8cc5ff!important;
    border-radius:13px!important;background:linear-gradient(135deg,#258cff 0%,#1267d8 55%,#084bb5 100%)!important;
    color:#fff!important;box-shadow:0 4px 14px rgba(22,119,232,.28)!important;
   }
   body>.bottom-nav .bnav-item[data-customer-nav] i,
   body>.bottom-nav .bnav-item[data-customer-nav] span,
   body>nav.bottom-nav .bnav-item[data-customer-nav] i,
   body>nav.bottom-nav .bnav-item[data-customer-nav] span{color:#fff!important}
  }
  @media(max-width:768px){
   body nav.bottom-nav>a.bnav-item[data-customer-nav],
   body nav.bottom-nav>a.bnav-item.py2-customer-login-highlight{
    display:flex!important;align-items:center!important;justify-content:center!important;
    min-height:42px!important;padding:6px 7px!important;margin:0 2px!important;
    border:2px solid #8cc5ff!important;border-radius:12px!important;
    background:linear-gradient(135deg,#258cff 0%,#1267d8 55%,#084bb5 100%)!important;
    color:#fff!important;box-shadow:0 4px 14px rgba(22,119,232,.32)!important;
    opacity:1!important;visibility:visible!important;
   }
   body nav.bottom-nav>a.bnav-item[data-customer-nav] i,
   body nav.bottom-nav>a.bnav-item[data-customer-nav] span,
   body nav.bottom-nav>a.bnav-item.py2-customer-login-highlight i,
   body nav.bottom-nav>a.bnav-item.py2-customer-login-highlight span{color:#fff!important}
  }
  @media(max-width:768px){
   body>nav.bottom-nav{
    position:fixed!important;left:0!important;right:0!important;bottom:0!important;top:auto!important;
    display:flex!important;align-items:stretch!important;justify-content:space-around!important;
    width:100%!important;height:calc(66px + env(safe-area-inset-bottom,0px))!important;min-height:66px!important;
    box-sizing:border-box!important;margin:0!important;padding:6px 6px env(safe-area-inset-bottom,0px)!important;
    border:0!important;border-top:1px solid #dbe6f4!important;border-radius:0!important;
    background:rgba(255,255,255,.98)!important;box-shadow:0 -5px 18px rgba(15,35,70,.09)!important;
    transform:none!important;z-index:10000!important;
   }
   body>nav.bottom-nav .bnav-item{
    display:flex!important;flex:1 1 0!important;min-width:0!important;max-width:none!important;
    height:auto!important;min-height:0!important;margin:0!important;padding:4px 2px!important;
    flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:3px!important;
    border:1px solid transparent!important;border-radius:10px!important;background:transparent!important;
    color:#52647b!important;text-decoration:none!important;font:750 10px/1.1 system-ui,sans-serif!important;
    white-space:nowrap!important;box-shadow:none!important;transform:none!important;
   }
   body>nav.bottom-nav .bnav-item i{display:block!important;font-size:18px!important;line-height:1!important}
   body>nav.bottom-nav .bnav-item span{display:block!important;max-width:100%!important;overflow:hidden!important;text-overflow:ellipsis!important;font-size:10px!important;line-height:1.1!important}
   body>nav.bottom-nav .bnav-item.active{color:#1267d8!important;background:#eaf3ff!important;border-color:#d4e7ff!important}
   body>nav.bottom-nav .bnav-item[data-customer-nav]{min-height:0!important;max-height:none!important;margin:0 2px!important;padding:4px 2px!important}
  }
  @media(max-width:768px){
   /* Mobile bar: 66px plus the device safe area, so footer content clears it. */
   body{padding-bottom:calc(66px + env(safe-area-inset-bottom, 0px))!important}
  }
  /* Keep any old account link out of the secondary header navigation. */
  body>nav.py2-quick-tabs>a[href="/account.html"],
  body>nav.py2-quick-tabs>a[href="account.html"]{display:none!important}
  [data-customer-nav],
  nav.bottom-nav>a[data-customer-nav],
  nav.bottom-nav>a.bnav-item.py2-customer-login-highlight{
   position:relative!important;isolation:isolate!important;
   display:flex!important;align-items:center!important;justify-content:center!important;
   min-height:48px!important;max-height:52px!important;
   padding:7px 10px!important;margin:4px 5px!important;
   border:2px solid #8cc5ff!important;border-radius:13px!important;
   background:linear-gradient(135deg,#258cff 0%,#1267d8 55%,#084bb5 100%)!important;
   color:#fff!important;
   box-shadow:0 4px 15px rgba(22,119,232,.42),inset 0 1px 0 rgba(255,255,255,.35)!important;
   text-shadow:0 1px 2px rgba(0,0,0,.18)!important;
   transform:none!important;
   transition:filter .18s ease,box-shadow .18s ease!important;
  }
  [data-customer-nav] i,
  [data-customer-nav] span,
  nav.bottom-nav>a.bnav-item.py2-customer-login-highlight i,
  nav.bottom-nav>a.bnav-item.py2-customer-login-highlight span{
   color:#fff!important;font-weight:900!important;
  }
  nav.bottom-nav>a[data-customer-nav] i{filter:drop-shadow(0 1px 2px rgba(0,0,0,.2))}
  [data-customer-nav]:hover,
  nav.bottom-nav>a.bnav-item.py2-customer-login-highlight:hover{
   filter:brightness(1.08)!important;
   box-shadow:0 5px 18px rgba(22,119,232,.5)!important;
  }
  [data-customer-nav]:focus-visible{
   outline:3px solid #60a5fa!important;outline-offset:2px!important;
  }
  .py2-customer-dashboard-drawer{
   position:fixed!important;inset:0 0 auto 0!important;z-index:2147483000!important;
   display:none!important;width:100%!important;height:100dvh!important;
   max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;
   overflow:hidden!important;background:transparent!important;
  }
  .py2-customer-dashboard-drawer.open{
   display:block!important;animation:py2CustomerDashboardEnter .24s cubic-bezier(.2,.75,.25,1) both;
  }
  .py2-customer-dashboard-drawer iframe{
   display:block!important;width:100%!important;height:100%!important;
   border:0!important;margin:0!important;padding:0!important;background:transparent!important;
  }
  @keyframes py2CustomerDashboardEnter{
   from{opacity:.82;transform:translateX(28px)}
   to{opacity:1;transform:translateX(0)}
  }
  @media(prefers-reduced-motion:reduce){
   .py2-customer-dashboard-drawer.open{animation:none!important}
   nav.bottom-nav>a[data-customer-nav]{transition:none!important}
  }
   /* Remove the upward nav shadow while the dashboard meets the bar. */
   body.py2-customer-dashboard-open>nav.bottom-nav,
   body.py2-customer-dashboard-open>.bottom-nav{box-shadow:none!important;filter:none!important}

  body.py2-customer-drawer-mode{background:#f3f6fc!important;color:#172b4d!important}
  body.py2-customer-drawer-mode>main{display:block!important;flex:1 1 0!important;width:100%!important;height:0!important;min-height:0!important;max-height:none!important;max-width:none!important;margin:0!important;padding:8px clamp(8px,2vw,22px) 0!important;overflow-x:hidden!important;overflow-y:auto!important;-webkit-overflow-scrolling:touch!important;overscroll-behavior-y:auto!important;touch-action:pan-y!important;box-sizing:border-box!important;background:transparent!important} body.py2-customer-drawer-mode #customer-dashboard-screen-host{display:block!important;width:min(1280px,100%)!important;height:auto!important;min-height:0!important;max-height:none!important;margin:0 auto!important;padding:0 2px 10px!important;overflow:visible!important} body.py2-customer-drawer-mode #customer-dashboard-screen-host>.py2-dashboard-screen{margin:0 auto 10px!important}
  body.py2-customer-drawer-mode .py2-customer-drawer-topbar{background:linear-gradient(110deg,#0c1d3a 0%,#123c70 58%,#1769d2 100%)!important;border:0!important;box-shadow:0 8px 26px rgba(10,35,75,.2)!important;color:#fff!important}
  body.py2-customer-drawer-mode .py2-customer-drawer-topbar{display:grid!important;grid-template-columns:76px minmax(0,1fr) 44px!important;align-items:center!important;column-gap:8px!important;position:relative!important;box-sizing:border-box!important;width:100%!important;min-width:0!important;padding:10px 12px!important;min-height:56px!important;overflow:visible!important;}
  body.py2-customer-drawer-mode .py2-customer-drawer-menu{grid-column:1!important;position:relative!important;z-index:3!important;justify-self:start!important;width:76px!important;min-width:76px!important;max-width:76px!important;box-sizing:border-box!important;}
  body.py2-customer-drawer-mode .py2-customer-drawer-brand{grid-column:2!important;position:relative!important;z-index:1!important;transform:none!important;width:100%!important;max-width:100%!important;min-width:0!important;justify-self:stretch!important;text-align:center!important;overflow:visible!important;box-sizing:border-box!important;}
  body.py2-customer-drawer-mode .py2-customer-drawer-brand strong{display:block!important;width:100%!important;max-width:100%!important;box-sizing:border-box!important;color:#fff!important;font-size:clamp(10px,3vw,13px)!important;font-weight:900!important;letter-spacing:.02em!important;line-height:1.12!important;white-space:normal!important;overflow:visible!important;text-overflow:clip!important;overflow-wrap:anywhere!important;word-break:normal!important;}
  body.py2-customer-drawer-mode .py2-customer-drawer-close{grid-column:3!important;position:relative!important;z-index:3!important;justify-self:end!important;width:40px!important;min-width:40px!important;max-width:40px!important;box-sizing:border-box!important;}
  body.py2-customer-drawer-mode .py2-customer-drawer-brand span{color:#b9d9ff!important;font-size:11px!important;letter-spacing:.06em!important}
  body.py2-customer-drawer-mode .py2-customer-drawer-brand span{color:#b9d9ff!important;font-size:11px!important;letter-spacing:.06em!important}
  body.py2-customer-drawer-mode .py2-customer-drawer-menu{background:#fff!important;border:1px solid #d5e5fa!important;color:#1459b8!important;box-shadow:0 3px 12px #001b4430!important}
  body.py2-customer-drawer-mode .py2-customer-drawer-close{background:#ffffff16!important;border:1px solid #ffffff55!important;color:#fff!important;box-shadow:none!important}
  body.py2-customer-drawer-mode main>section.py2-dashboard-section-active{display:block!important;width:min(1120px,100%)!important;max-width:1120px!important;margin:0 auto 22px!important;padding:clamp(18px,2.8vw,30px)!important;border:1px solid #e0e8f4!important;border-radius:20px!important;background:#fff!important;color:#172b4d!important;box-shadow:0 12px 34px rgba(20,48,88,.07)!important}
  body.py2-customer-drawer-mode main>section.py2-dashboard-section-active h1,body.py2-customer-drawer-mode main>section.py2-dashboard-section-active h2,body.py2-customer-drawer-mode main>section.py2-dashboard-section-active h3{color:#142f55!important;letter-spacing:-.025em!important}
  body.py2-customer-drawer-mode main>section.py2-dashboard-section-active p{color:#62738b}
  body.py2-customer-drawer-mode main>section#account-panel.py2-dashboard-section-active{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important}
  body.py2-customer-drawer-mode main>section#account-panel.py2-dashboard-parent-section{padding:0!important;border:0!important;background:transparent!important;box-shadow:none!important}
  body.py2-customer-drawer-mode #account-panel.py2-dashboard-parent-section>.panel:first-child{display:none!important}
  body.py2-customer-drawer-mode #account-panel.py2-dashboard-parent-section>section.py2-dashboard-section-active{display:block!important;width:100%!important;margin:0 auto 22px!important;padding:clamp(18px,2.8vw,30px)!important;border:1px solid #e0e8f4!important;border-radius:20px!important;background:#fff!important;box-shadow:0 12px 34px rgba(20,48,88,.07)!important}
  body.py2-customer-drawer-mode #account-panel.py2-dashboard-section-active>.panel:first-child{padding:clamp(18px,2.8vw,30px)!important;border:1px solid #e0e8f4!important;border-radius:20px!important;background:#fff!important;box-shadow:0 12px 34px rgba(20,48,88,.07)!important}
  body.py2-customer-drawer-mode .customer-dashboard-nav.py2-customer-section-menu-host{background:#fff!important;border-right:1px solid #dce6f4!important;box-shadow:20px 0 54px rgba(10,35,75,.2)!important}
  body.py2-customer-drawer-mode .py2-customer-section-menu-heading strong{color:#17365f!important}
  body.py2-customer-drawer-mode .py2-customer-section-menu a{background:#f5f8fd!important;color:#405775!important;border:1px solid #e8eef7!important}
  body.py2-customer-drawer-mode .py2-customer-section-menu a[aria-current="page"]{background:#eaf3ff!important;border-color:#b9d6fa!important;color:#1459b8!important}
  body.py2-customer-drawer-mode .btn.primary{background:linear-gradient(120deg,#1769d2,#0e55b3)!important;color:#fff!important}
  body.py2-customer-drawer-mode .filter-chip.active{background:#1459b8!important;border-color:#1459b8!important}
  body.py2-customer-drawer-mode .stat-card{border-color:#e3ebf6!important;border-radius:15px!important;box-shadow:0 5px 18px rgba(20,48,88,.05)!important}
  body.py2-customer-drawer-mode .stat-green{background:#eaf3ff!important;color:#1769d2!important}
  body.py2-customer-drawer-mode .chart-bar{background:linear-gradient(90deg,#1769d2,#78b4ff)!important}
  @media(max-width:600px){body.py2-customer-drawer-mode>main{padding:9px 7px 0!important}body.py2-customer-drawer-mode #customer-dashboard-screen-host>.py2-dashboard-screen{padding:14px 11px!important;margin-bottom:9px!important;border-radius:16px!important}body.py2-customer-drawer-mode main>section.py2-dashboard-section-active{padding:16px!important;border-radius:16px!important}}
 `;
 document.head.appendChild(style);
}

function enforceDesktopBottomNavigation(){
 const desktop=window.matchMedia&&window.matchMedia("(min-width:769px)").matches;
 const navs=document.querySelectorAll(".bottom-nav");
 navs.forEach(nav=>{
  if(desktop){
   const set=(el,styles)=>Object.entries(styles).forEach(([k,v])=>el.style.setProperty(k,v,"important"));
   set(nav,{display:"flex",position:"fixed",left:"0",right:"0",bottom:"0",top:"auto",width:"100%",height:"76px","min-height":"76px",margin:"0",padding:"8px 24px","box-sizing":"border-box","align-items":"center","justify-content":"center",gap:"clamp(12px,3vw,42px)","z-index":"10000",background:"rgba(255,255,255,.98)",border:"0","border-top":"1px solid #dbe6f4","border-radius":"0","box-shadow":"0 -8px 28px rgba(15,35,70,.10)","backdrop-filter":"blur(12px)","-webkit-backdrop-filter":"blur(12px)",transform:"none",visibility:"visible",opacity:"1"});
   nav.setAttribute("aria-label","PhoneYa2 main navigation");
   nav.querySelectorAll(".bnav-item").forEach(item=>{
    set(item,{display:"flex",flex:"0 1 170px","min-width":"100px","max-width":"190px",width:"auto",height:"48px","min-height":"48px",padding:"0 18px",margin:"0","flex-direction":"row","align-items":"center","justify-content":"center",gap:"10px",overflow:"visible","white-space":"nowrap","font-size":"13px","font-weight":"800",color:"#34445d",background:"transparent",border:"1px solid transparent","border-radius":"13px",visibility:"visible",opacity:"1",transform:"none"});
    const icon=item.querySelector("i");if(icon)set(icon,{display:"inline-block","font-size":"17px","line-height":"1"});
    const label=item.querySelector("span");if(label)set(label,{display:"inline","max-width":"none",overflow:"visible","font-size":"13px","font-weight":"800",color:"inherit"});
    if(item.classList.contains("active"))set(item,{color:"#1267d8",background:"#eaf3ff",border:"1px solid #c9e0ff"});
   });
   const login=nav.querySelector("[data-customer-nav]");
   if(login){set(login,{flex:"0 0 132px",width:"132px",padding:"0 18px",background:"linear-gradient(135deg,#258cff 0%,#1267d8 55%,#084bb5 100%)",color:"#fff",border:"2px solid #8cc5ff","box-shadow":"0 4px 14px rgba(22,119,232,.28)"});login.querySelectorAll("i,span").forEach(el=>set(el,{color:"#fff"}));}
   document.body.style.setProperty("padding-bottom","86px","important");
  }else{
   ["display","position","left","right","bottom","top","width","height","min-height","margin","padding","box-sizing","align-items","justify-content","gap","z-index","background","border","border-top","border-radius","box-shadow","backdrop-filter","-webkit-backdrop-filter","transform","visibility","opacity"].forEach(k=>nav.style.removeProperty(k));
   nav.querySelectorAll(".bnav-item,i,span").forEach(el=>{if(el.closest("[data-customer-nav]"))return;["display","flex","min-width","max-width","width","height","min-height","padding","margin","flex-direction","align-items","justify-content","gap","overflow","white-space","font-size","font-weight","color","background","border","border-radius","visibility","opacity","transform","box-shadow"].forEach(k=>el.style.removeProperty(k));});
   document.body.style.removeProperty("padding-bottom");
   nav.style.setProperty("bottom","0","important");
   nav.style.setProperty("margin-bottom","0","important");
   nav.style.setProperty("transform","none","important");
  }
 });
}
function removeHeaderAccountLink(){
 document.querySelectorAll("nav.py2-quick-tabs a[href]").forEach(link=>{
  try{
   if(new URL(link.getAttribute("href"),location.href).pathname.replace(/\/+$/,"")==="/account.html")link.remove();
  }catch(_){}
 });
}

function ensureDesktopHeaderLogin(){
 const header=document.querySelector(".top-header-inner, .top-inner");
 if(!header||header.querySelector("[data-customer-nav-desktop]"))return;
 const login=document.createElement("a");
 login.href="/customer-dashboard.html";
 login.className="py2-desktop-customer-login";
 login.dataset.customerNav="1";
 login.dataset.customerNavDesktop="1";
 login.setAttribute("aria-label","Log in to your PhoneYa2 customer dashboard");
 login.innerHTML='<i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i><span data-customer-nav-label>LOGIN</span>';
 const anchor=header.querySelector(".header-cart-cta")||header.querySelector(".hamburger, .community-notification-button, .community-menu-wrap");
 if(anchor)header.insertBefore(login,anchor);
 else header.appendChild(login);
}

function applyCustomerNavigation(signedIn){
 document.querySelectorAll("[data-customer-nav]").forEach(link=>{
  const label=link.querySelector("[data-customer-nav-label]");
  const icon=link.querySelector("i");
  const dashboardOpen=!!(customerDrawer&&customerDrawer.classList.contains("open"));
  if(label)label.textContent=dashboardOpen?"CLOSE":(signedIn?"PROFILE":"LOGIN");
  if(icon)icon.className=dashboardOpen?"fa-solid fa-xmark":(signedIn?"fa-solid fa-user-check":"fa-solid fa-right-to-bracket");
  link.href="/customer-dashboard.html";
  link.setAttribute("aria-label",dashboardOpen?"Close your PhoneYa2 customer dashboard":(signedIn?"Open your PhoneYa2 customer dashboard":"Log in to your PhoneYa2 customer dashboard"));
  link.setAttribute("aria-expanded",String(dashboardOpen));
  link.classList.add("py2-customer-login-highlight");
  if(link.dataset.customerNavDesktop==="1")link.style.removeProperty("display");
  else link.style.setProperty("display","inline-flex","important");
  link.style.setProperty("position","relative","important");
  link.style.setProperty("align-items","center","important");
  link.style.setProperty("justify-content","center","important");
  link.style.setProperty("min-height","48px","important");
  link.style.setProperty("min-width","76px","important");
  link.style.setProperty("margin","4px 5px","important");
  link.style.setProperty("background","linear-gradient(135deg,#258cff 0%,#1267d8 55%,#084bb5 100%)","important");
  link.style.setProperty("border","2px solid #8cc5ff","important");
  link.style.setProperty("border-style","solid","important");
  link.style.setProperty("border-radius","13px","important");
  link.style.setProperty("box-shadow","0 4px 15px rgba(22,119,232,.42),inset 0 1px 0 rgba(255,255,255,.35)","important");
  link.style.setProperty("color","#fff","important");
  link.style.setProperty("padding","7px 12px","important");
  link.style.setProperty("opacity","1","important");
  link.style.setProperty("visibility","visible","important");
 });
}

async function refreshCustomerNavigation(){
 try{
  const response=await fetch("/api/customer-auth",{headers:{accept:"application/json"},credentials:"same-origin",cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  customerIsSignedIn=!!(response.ok&&data.authenticated&&data.customer);
  applyCustomerNavigation(customerIsSignedIn);
 }catch(_){customerIsSignedIn=false;applyCustomerNavigation(false);}
}

function syncCustomerDashboardViewport(){
 if(!customerDrawer)return;
 /* Keep the actual storefront navigation mounted above the dashboard iframe
    on every viewport. Do not depend on its stylesheet becoming visible later. */
 const nav=document.querySelector("body > nav.bottom-nav, body nav.bottom-nav");
 let drawerHeight=window.innerHeight;
 if(nav){
  const set=(name,value)=>nav.style.setProperty(name,value,"important");
  set("display","flex");
  set("position","fixed");
  set("left","0");
  set("right","0");
  set("bottom","0");
  set("top","auto");
  set("z-index","2147483001");
  set("visibility","visible");
  set("opacity","1");
  set("transform","none");
  const rect=nav.getBoundingClientRect();
  const measured=rect.height||nav.offsetHeight;
  if(measured>0){
   /* The drawer ends at the bar's top edge; the bar itself remains untouched. */
   drawerHeight=Math.max(0,Math.min(window.innerHeight,Math.floor(window.innerHeight- measured)));
  }
 }
 customerDrawer.style.setProperty("position","fixed","important");
 customerDrawer.style.setProperty("top","0px","important");
 customerDrawer.style.setProperty("bottom","auto","important");
 customerDrawer.style.setProperty("height",drawerHeight+"px","important");
 customerDrawer.style.setProperty("max-height",drawerHeight+"px","important");
 const frame=customerDrawer.querySelector("iframe");
 if(frame){frame.style.setProperty("height","100%","important");frame.style.setProperty("width","100%","important");}
}
function closeCustomerDashboard(){
 if(!customerDrawer||!customerDrawer.classList.contains("open"))return;
 const drawer=customerDrawer;
 drawer.classList.remove("open");
 document.body.classList.remove("py2-customer-dashboard-open");
 drawer.setAttribute("aria-hidden","true");
 drawer.inert=true;
 document.body.style.overflow=previousBodyOverflow;
 window.scrollTo(0,previousScrollY);
 if(activeTrigger&&activeTrigger.isConnected){
  try{activeTrigger.focus({preventScroll:true});}catch(_){activeTrigger.focus();}
 }
 activeTrigger=null;
 // Restore the visible PROFILE/LOGIN state immediately; refresh auth in the background.
 applyCustomerNavigation(customerIsSignedIn);
 refreshCustomerNavigation();
}

function openCustomerDashboard(trigger){
 if(customerDrawer&&customerDrawer.classList.contains("open")){
  closeCustomerDashboard();
  return;
 }
 if(customerDrawer){
  activeTrigger=trigger||document.activeElement;
  previousScrollY=window.scrollY||window.pageYOffset||0;
  previousBodyOverflow=document.body.style.overflow;
  document.body.style.overflow="hidden";
  customerDrawer.inert=false;
  customerDrawer.setAttribute("aria-hidden","false");
  customerDrawer.classList.add("open");
   document.body.classList.add("py2-customer-dashboard-open");
  syncCustomerDashboardViewport();
  applyCustomerNavigation(customerIsSignedIn);
  const existingFrame=customerDrawer.querySelector("iframe");
  if(existingFrame){try{existingFrame.contentWindow.focus();}catch(_){}}
  return;
 }
 activeTrigger=trigger||document.activeElement;
 previousScrollY=window.scrollY||window.pageYOffset||0;
 previousBodyOverflow=document.body.style.overflow;
 document.body.style.overflow="hidden";

 const drawer=document.createElement("div");
 drawer.className="py2-customer-dashboard-drawer open";
 drawer.id="py2-customer-dashboard-drawer";
 drawer.setAttribute("role","dialog");
 drawer.setAttribute("aria-modal","true");
 drawer.setAttribute("aria-label","PhoneYa2 customer dashboard");
 drawer.setAttribute("aria-hidden","false");

 const frame=document.createElement("iframe");
 frame.title="PhoneYa2 customer dashboard";
 frame.setAttribute("allow","clipboard-read; clipboard-write");
 frame.src="/customer-dashboard.html?drawer=1"+(customerIsSignedIn?"":"&login-only=1");
 drawer.appendChild(frame);
 document.body.appendChild(drawer);
 customerDrawer=drawer;
 document.body.classList.add("py2-customer-dashboard-open");
 syncCustomerDashboardViewport();
 applyCustomerNavigation(customerIsSignedIn);

 frame.addEventListener("load",()=>{syncCustomerDashboardViewport();try{frame.contentWindow.focus();}catch(_){}},{once:true});
}

function setupParentDashboardDrawer(){
 document.addEventListener("click",event=>{
  const link=event.target.closest("[data-customer-nav]");
  if(!link)return;
  if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  if(customerDrawer&&customerDrawer.classList.contains("open"))closeCustomerDashboard();
  else openCustomerDashboard(link);
 },true);

 document.addEventListener("keydown",event=>{
  if(event.key==="Escape"&&customerDrawer&&customerDrawer.classList.contains("open")){
   event.preventDefault();
   closeCustomerDashboard();
  }
 });

 window.addEventListener("message",event=>{
  if(event.origin!==location.origin||!customerDrawer)return;
  const frame=customerDrawer.querySelector("iframe");
  if(!frame||event.source!==frame.contentWindow)return;
  if(event.data&&event.data.type==="phoneya2:customer-dashboard-close"){closeCustomerDashboard();return;}
  if(event.data&&event.data.type==="phoneya2:customer-dashboard-navigate"){
   const target=new URL(String(event.data.href||"/"),location.origin);
   if(target.origin!==location.origin)return;
   closeCustomerDashboard();
   window.location.assign(target.pathname+target.search+target.hash);
  }
 });
}

function revealCustomerDashboardAfterLogin(){
 document.documentElement.classList.remove("py2-customer-login-only");
 const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete("login-only");
 history.replaceState({},document.title,cleanUrl.pathname+cleanUrl.search+cleanUrl.hash);
}
window.addEventListener("phoneya2:customer-authenticated",revealCustomerDashboardAfterLogin);

function setupEmbeddedDashboardDrawer(){
 if(new URLSearchParams(location.search).get(DRAWER_PARAM)!==DRAWER_VALUE)return;
 const loginOnly=new URLSearchParams(location.search).get("login-only")==="1";
 document.documentElement.classList.add("py2-customer-drawer-mode");
 document.body.classList.add("py2-customer-drawer-mode");
 if(loginOnly)document.documentElement.classList.add("py2-customer-login-only");
 const topbar=document.createElement("header");
 topbar.className="py2-customer-drawer-topbar";
 const menuButton=document.createElement("button");
 menuButton.type="button";menuButton.className="py2-customer-drawer-menu";
 menuButton.setAttribute("aria-expanded","false");
 menuButton.innerHTML='<span aria-hidden="true">☰</span><span>Menu</span>';
 const brand=document.createElement("div");brand.className="py2-customer-drawer-brand";
 brand.innerHTML='<strong>CUSTOMER DASHBOARD</strong>';
 const close=document.createElement("button");close.type="button";close.className="py2-customer-drawer-close";
 close.setAttribute("aria-label","Close customer dashboard");
 close.innerHTML='<span aria-hidden="true">×</span>';
 close.addEventListener("click",()=>window.parent.postMessage({type:"phoneya2:customer-dashboard-close"},location.origin));
 topbar.append(menuButton,brand,close);
 document.body.insertBefore(topbar,document.body.firstChild);
 const refreshStyles=document.createElement("link");refreshStyles.rel="stylesheet";refreshStyles.href="/customer-dashboard-shell.css?v=20261217-rewards-journey1";document.head.appendChild(refreshStyles);
 const polishScript=document.createElement("script");polishScript.src="/customer-dashboard-polish.js?v=20261217-overview-orders1";polishScript.defer=true;document.body.appendChild(polishScript);
 document.addEventListener("keydown",event=>{
  if(event.key==="Escape"){
   const panel=document.querySelector(".py2-customer-menu-panel");
   if(panel&&panel.classList.contains("is-open")){
    panel.classList.remove("is-open");
    document.querySelector(".py2-customer-menu-backdrop")?.classList.remove("is-visible");
    panel.setAttribute("aria-hidden","true");menuButton.setAttribute("aria-expanded","false");
   }else window.parent.postMessage({type:"phoneya2:customer-dashboard-close"},location.origin);
  }
 });
}
function init(){
 installCustomerNavigationStyles();
 enforceDesktopBottomNavigation();
 removeHeaderAccountLink();
 /* Desktop navigation now uses the shared bottom bar. */
 setupEmbeddedDashboardDrawer();
 if(new URLSearchParams(location.search).get(DRAWER_PARAM)!==DRAWER_VALUE)setupParentDashboardDrawer();
 refreshCustomerNavigation();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});
else init();
window.addEventListener("pageshow",event=>{enforceDesktopBottomNavigation();removeHeaderAccountLink();if(event.persisted)refreshCustomerNavigation();});
window.addEventListener("resize",()=>{enforceDesktopBottomNavigation();if(customerDrawer&&customerDrawer.classList.contains("open"))syncCustomerDashboardViewport();},{passive:true});
})();