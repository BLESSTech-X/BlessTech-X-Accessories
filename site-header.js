(()=>{'use strict';
if('serviceWorker'in navigator&&location.protocol==='https:'){navigator.serviceWorker.register('/sw.js').catch(()=>{});}
const prefetched=new Set();
function prefetch(link){if(!link||link.target&&link.target!=='_self'||link.hasAttribute('download'))return;let u;try{u=new URL(link.href,location.href)}catch(_){return}if(u.origin!==location.origin||u.pathname.startsWith('/admin')||!(u.pathname==='/'||u.pathname.endsWith('.html'))||u.href===location.href||prefetched.has(u.href))return;prefetched.add(u.href);fetch(u.href,{credentials:'same-origin',headers:{'X-PhoneYa2-Prefetch':'1'}}).catch(()=>{});}
document.addEventListener('pointerover',e=>{if(e.pointerType!=='mouse')return;const a=e.target.closest&&e.target.closest('a[href]');if(a)setTimeout(()=>{if(a.matches(':hover'))prefetch(a)},140)},{passive:true});
// Do not prefetch on touchstart: scroll gestures often begin over links on mobile.

const root=document.documentElement,body=document.body;
(function removeLegacyPageHeaderRules(){
 const owned=/(?:^|[\s>+~.#:(])(?:top-header|top-header-inner|logo-wrap|logo-img|logo-brand-name|brand-phone-word|brand-phone-ya|brand-phone-two|logo-brand-sub|header-search|search-box|header-cart-cta|cart-emoji|cart-word|cart-count|hamburger|desk-nav|desktop-header-menu|header-inner|py2-shared-desktop-nav|py2-global-blog-button)\b|(?:^|[\s>+~])(?:header|nav)(?=$|[\s.#:[>+~])|:has\(\s*\.top-header\s*\)/i;
 const splitSelectors=value=>{const out=[];let part='',depth=0,quote='';for(const ch of value){if(quote){part+=ch;if(ch===quote)quote='';continue;}if(ch==='"'||ch==="'"){quote=ch;part+=ch;continue;}if(ch==='('||ch==='[')depth++;if(ch===')'||ch===']')depth=Math.max(0,depth-1);if(ch===','&&depth===0){out.push(part.trim());part='';}else part+=ch;}if(part.trim())out.push(part.trim());return out;};
 const cleanRules=rules=>{for(let i=rules.length-1;i>=0;i--){const rule=rules[i];if(typeof rule.selectorText==='string'&&rule.style){const selectors=splitSelectors(rule.selectorText);const kept=selectors.filter(s=>!owned.test(s));if(!kept.length){rules.deleteRule(i);continue;}if(kept.length!==selectors.length){try{rule.selectorText=kept.join(', ');}catch(_){rules.deleteRule(i);continue;}}if(kept.some(s=>/^\s*(?:html|body)(?:\s|$|[.#:[>+~])?/i.test(s))){rule.style.removeProperty('padding-top');rule.style.removeProperty('margin-top');rule.style.removeProperty('scroll-padding-top');}}else if(rule.cssRules){try{cleanRules(rule.cssRules);if(!rule.cssRules.length)rules.deleteRule(i);}catch(_){}}}};
 document.querySelectorAll('style').forEach(node=>{try{if(node.sheet)cleanRules(node.sheet.cssRules);}catch(_){}});
})();
const header=document.querySelector('body>.top-header');
const tabs=location.pathname.startsWith('/community')?document.querySelector('body>nav.py2-quick-tabs'):null;
if(tabs)tabs.remove();
const cats=document.querySelector('body>.cat-nav');

/* Canonical storefront header DOM: reuse working controls, standardise order and navigation. */
(function normalizeStoreHeader(){
 const bar=document.querySelector('body>.top-header'),inner=bar&&bar.querySelector(':scope > .top-header-inner');if(!inner)return;
 const pick=s=>inner.querySelector(s);
 let logo=pick('.logo-wrap');if(!logo){logo=document.createElement('a');logo.className='logo-wrap';logo.href='/';logo.setAttribute('aria-label','PhoneYa2 Accessories home');logo.innerHTML='<img class="logo-img" src="https://i.ibb.co/s9CG52wV/file-0000000059948211a0bdd52c4d236852-1.jpg" alt="PhoneYa2 Accessories"><span class="logo-text-block"><span class="logo-brand-name">PhoneYa2</span><span class="logo-brand-sub">Accessories</span></span>';}
 let search=pick('.header-search');if(!search){search=document.createElement('div');search.className='header-search';search.innerHTML='<form class="search-box" role="search"><input type="search" id="main-search" placeholder="Search cases, chargers, cables, earphones…" autocomplete="off" aria-label="Search products"><button type="submit" aria-label="Search products"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button></form>';}
 else{let input=search.querySelector('input');if(!input){input=document.createElement('input');input.type='search';input.placeholder='Search products…';input.setAttribute('aria-label','Search products');search.append(input);}if(!input.id)input.id='main-search';let form=search.querySelector('form');if(!form){form=document.createElement('form');form.className='search-box';form.setAttribute('role','search');const button=search.querySelector('button')||document.createElement('button');button.type='submit';button.innerHTML=button.innerHTML||'<i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>';form.append(input,button);search.replaceChildren(form);}}
 let cart=pick('.header-cart-cta');if(!cart){cart=document.createElement('a');cart.className='header-cart-cta';cart.href='/cart.html';cart.setAttribute('aria-label','View your cart');cart.innerHTML='<span class="cart-emoji">🛒</span><span class="cart-word">View Your Cart</span>';}
 if(!cart.querySelector('[data-cart-count]')){const count=document.createElement('span');count.className='cart-count';count.setAttribute('data-cart-count','');count.textContent='0';cart.append(count);}
 let menu=pick('.hamburger');if(!menu){menu=document.createElement('button');menu.type='button';menu.className='hamburger';menu.innerHTML='<i class="fa-solid fa-bars" aria-hidden="true"></i>';}
 menu.id='hamburger';menu.type='button';menu.setAttribute('aria-label','Open menu');menu.setAttribute('aria-controls','mob-nav');menu.setAttribute('aria-expanded','false');
 const nav=document.createElement('nav');nav.className='py2-shared-desktop-nav';nav.setAttribute('aria-label','Main navigation');nav.innerHTML='<a href="/">Home</a><a href="/shop.html">Shop</a><a href="/blog.html">Blog</a><a href="/about.html">About</a><a href="/contact.html">Contact</a>';
 inner.replaceChildren(menu,logo,search,nav,cart);
})();


/* PhoneYa2 shared storefront header system.
   Keep page markup and existing cart/search actions intact; this file owns the
   common header geometry, brand treatment, controls, and responsive behaviour. */
(function installSharedStoreHeader(){
 if(document.getElementById('py2-shared-store-header-style'))return;
 const style=document.createElement('style');
 style.id='py2-shared-store-header-style';
 style.textContent=`
  html,body{margin-top:0!important;padding-top:0!important}
  body>.top-header{margin:0!important;top:0!important;left:0!important;right:0!important;position:fixed!important;inset:0 0 auto 0!important;width:100%!important;z-index:5000!important;transform:none!important;}
  body>.top-header>.top-header-inner{display:flex!important;align-items:center!important;flex-wrap:nowrap!important;width:100%!important;max-width:1280px!important;min-height:68px!important;height:auto!important;margin:0 auto!important;padding:8px 18px!important;gap:clamp(8px,1.2vw,16px)!important;box-sizing:border-box!important}
  body>.top-header .py2-shared-desktop-nav{display:flex!important;align-items:center!important;justify-content:center!important;gap:4px!important;margin-left:auto!important;flex:0 1 auto!important;min-width:0!important}
  body>.top-header .py2-shared-desktop-nav a{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-height:38px!important;padding:7px 10px!important;border-radius:9px!important;color:#526176!important;font:700 12px/1.2 'DM Sans',system-ui,sans-serif!important;text-decoration:none!important;white-space:nowrap!important}
  body>.top-header .py2-shared-desktop-nav a:hover{background:#f1f6fc!important;color:#155fc0!important}
  body>.top-header .header-search{display:block!important;flex:1 1 220px!important;min-width:100px!important;max-width:460px!important}
  body>.top-header .header-search form,body>.top-header .header-search .search-box{display:flex!important;width:100%!important;height:42px!important;margin:0!important;border:1.5px solid #e16a2d!important;border-radius:11px!important;overflow:hidden!important}
  body>.top-header .header-search input{flex:1 1 auto!important;width:100%!important;min-width:0!important;height:100%!important}
  body>.top-header .header-search button{flex:0 0 44px!important;min-width:44px!important;background:#f06423!important;color:#fff!important}
  body>.top-header .hamburger{display:none!important}
  @media(max-width:980px){body>.top-header>.top-header-inner{gap:9px!important;padding:8px 12px!important}body>.top-header .py2-shared-desktop-nav{display:none!important}body>.top-header .hamburger{display:inline-flex!important;align-items:center!important;justify-content:center!important;flex:0 0 40px!important;width:40px!important;height:40px!important}body>.top-header .header-search{max-width:none!important}}
  @media(max-width:620px){body>.top-header>.top-header-inner{min-height:60px!important;padding:7px 10px!important;gap:8px!important}body>.top-header .logo-img{width:39px!important;height:39px!important}body>.top-header .logo-brand-name{font-size:15px!important}body>.top-header .logo-brand-sub{font-size:8px!important}body>.top-header .header-search{display:none!important}body>.top-header .header-cart-cta{min-height:39px!important;padding:7px 9px!important}body>.top-header .hamburger{width:38px!important;height:38px!important;flex-basis:38px!important}}

  body>.top-header{
   position:sticky!important;top:0!important;z-index:1200!important;
   width:100%!important;background:#fff!important;
   border-bottom:1px solid #e5eaf1!important;
   box-shadow:0 3px 18px rgba(16,35,62,.075)!important;
  }
  body>.top-header>.top-header-inner{
   width:min(100%,1280px)!important;min-height:68px!important;height:auto!important;
   margin:0 auto!important;padding:8px 18px!important;box-sizing:border-box!important;
   display:flex!important;flex-wrap:nowrap!important;align-items:center!important;
   gap:clamp(8px,1.35vw,18px)!important;
  }
  .top-header .logo-wrap{
   display:flex!important;align-items:center!important;gap:9px!important;
   flex:0 0 auto!important;min-width:0!important;text-decoration:none!important;
  }
  .top-header .logo-img{width:44px!important;height:44px!important;object-fit:contain!important;border-radius:10px!important}
  .top-header .logo-brand-name{font:800 17px/1.05 Syne,system-ui,sans-serif!important;color:#172033!important;white-space:nowrap!important}
  .top-header .logo-brand-sub{font:750 9px/1.2 system-ui,sans-serif!important;letter-spacing:1.25px!important;color:#718096!important;margin-top:4px!important}
  .top-header .header-search{flex:1 1 220px!important;min-width:100px!important;max-width:520px!important}
  .top-header .header-search .search-box{height:42px!important;border:1.5px solid #e16a2d!important;border-radius:11px!important;overflow:hidden!important}
  .top-header .header-search input{min-width:0!important;height:100%!important;font:500 13px/1.2 'DM Sans',system-ui,sans-serif!important}
  .top-header .header-search button{min-width:44px!important;background:#f06423!important;color:#fff!important}
  .top-header .desktop-header-menu,.top-header .desk-nav{
   display:flex!important;align-items:center!important;justify-content:center!important;
   gap:clamp(2px,.5vw,8px)!important;flex:0 1 auto!important;margin-left:auto!important;min-width:0!important
  }
  .top-header .desktop-header-menu a,.top-header .desk-nav a,.top-header .dnav-link{
   display:inline-flex!important;align-items:center!important;justify-content:center!important;
   gap:7px!important;min-height:38px!important;padding:7px 10px!important;
   border-radius:9px!important;color:#526176!important;font:700 12px/1.2 'DM Sans',system-ui,sans-serif!important;
   text-decoration:none!important;white-space:nowrap!important;transition:background .16s,color .16s!important
  }
  .top-header .desktop-header-menu a:hover,.top-header .desk-nav a:hover,.top-header .dnav-link:hover,
  .top-header .dnav-link.active{background:#f1f6fc!important;color:#155fc0!important}
  .top-header .header-cart-cta{
   display:inline-flex!important;align-items:center!important;justify-content:center!important;
   gap:7px!important;min-height:42px!important;padding:8px 12px!important;flex:0 0 auto!important;
   border:1px solid #ffd3bd!important;border-radius:11px!important;background:#fff5ef!important;
   color:#b84412!important;font:800 12px/1.1 'DM Sans',system-ui,sans-serif!important;text-decoration:none!important;
   white-space:nowrap!important
  }
  .top-header .cart-count{display:inline-flex!important;align-items:center!important;justify-content:center!important;min-width:19px!important;height:19px!important;padding:0 5px!important;border-radius:20px!important;background:#f06423!important;color:#fff!important;font:850 10px/1 system-ui,sans-serif!important}
  .top-header .hamburger{display:none!important;flex:0 0 40px!important;width:40px!important;height:40px!important;align-items:center!important;justify-content:center!important;border:1px solid #e2e8f0!important;border-radius:10px!important;background:#fff!important;color:#1c3556!important;font-size:19px!important}
  @media(max-width:980px){
   body>.top-header>.top-header-inner{gap:9px!important;padding:8px 12px!important}
   .top-header .desktop-header-menu,.top-header .desk-nav{display:none!important}
   .top-header .hamburger{display:inline-flex!important}
   .top-header .header-search{max-width:none!important}
  }
  @media(max-width:620px){
   body>.top-header>.top-header-inner{min-height:60px!important;padding:7px 10px!important;gap:8px!important}
   .top-header .logo-img{width:39px!important;height:39px!important}
   .top-header .logo-brand-name{font-size:15px!important}
   .top-header .logo-brand-sub{font-size:8px!important;letter-spacing:1px!important}
   .top-header .header-search{display:none!important}
   .top-header .header-cart-cta{min-height:39px!important;padding:7px 9px!important;gap:5px!important}
   .top-header .header-cart-cta .cart-word{font-size:11px!important}
   .top-header .hamburger{width:38px!important;height:38px!important;flex-basis:38px!important}
  }
  .top-header-inner>.py2-notify-wrap{flex:0 0 42px!important;width:42px!important;min-width:42px!important;margin:0!important;position:relative!important;z-index:5002!important}
  .top-header-inner>.py2-notify-wrap>.py2-notify-bell{width:42px!important;height:42px!important;min-width:42px!important;border-radius:11px!important;display:inline-flex!important;align-items:center!important;justify-content:center!important}
  .top-header-inner>.py2-notify-wrap>.py2-notify-panel{z-index:6000!important}
  @media(max-width:620px){.top-header-inner>.py2-notify-wrap{flex-basis:36px!important;width:36px!important;min-width:36px!important}.top-header-inner>.py2-notify-wrap>.py2-notify-bell{width:36px!important;height:36px!important;min-width:36px!important}}
  @media(max-width:370px){.top-header .header-cart-cta .cart-word{display:none!important}}
 `;
 document.head.appendChild(style);
})();

let measureFrame=0;
function measure(){cancelAnimationFrame(measureFrame);measureFrame=requestAnimationFrame(()=>{const hh=header?Math.ceil(header.getBoundingClientRect().height):72;const th=tabs?Math.ceil(tabs.getBoundingClientRect().height):0;root.style.setProperty('--py2-header-height',hh+'px');root.style.setProperty('--py2-tabs-height',th+'px');body.style.setProperty('padding-top',hh+'px','important');if(cats)cats.style.setProperty('top',(hh+th)+'px','important')});}
measure();window.addEventListener('resize',measure,{passive:true});window.addEventListener('load',measure,{once:true});if('ResizeObserver'in window){const ro=new ResizeObserver(measure);if(header)ro.observe(header);if(tabs)ro.observe(tabs);}

const btn=document.getElementById('hamburger');
let drawer=document.querySelector('body>.mob-nav,body>#mob-nav,body>.mobile-nav,body>#mobile-nav,body>.py2-header-drawer');
const menuMarkup='<div class="mob-nav-panel"><div class="mob-nav-hdr"><div style="display:flex;align-items:center;gap:10px"><img src="https://i.ibb.co/s9CG52wV/file-0000000059948211a0bdd52c4d236852-1.jpg" alt="PhoneYa2" style="height:36px;width:36px;object-fit:contain;border-radius:6px" onerror="this.style.display=\'none\'"><div class="mob-nav-hdr-text"><div class="mob-nav-hdr-brand"><span class="brand-phone-word">Phone</span><span class="brand-phone-ya">Ya</span><span class="brand-phone-two">2</span></div><div class="mob-nav-hdr-sub">Accessories</div></div></div><button type="button" class="mob-nav-close" data-menu-close aria-label="Close menu" title="Close menu"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div><form class="py2-menu-search" role="search"><label for="py2-menu-search-input">Find products</label><div class="search-box"><input type="search" id="py2-menu-search-input" placeholder="Search products…" autocomplete="off"><button type="submit" aria-label="Search products"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i></button></div></form><nav class="mob-nav-links" aria-label="Main navigation"><a href="/"><i class="fa-solid fa-house"></i> Home</a><a href="/shop.html"><i class="fa-solid fa-bag-shopping"></i> Shop</a><a href="/account.html" data-customer-nav><i class="fa-solid fa-right-to-bracket"></i> <span data-customer-nav-label>LOGIN</span></a><a href="/about.html"><i class="fa-solid fa-circle-info"></i> About</a><a href="/contact.html"><i class="fa-solid fa-envelope"></i> Contact</a><a href="/cart.html"><i class="fa-solid fa-cart-shopping"></i> Cart</a><a href="/blog.html"><i class="fa-solid fa-book-open"></i> Blog</a><a href="/return-policy.html"><i class="fa-solid fa-rotate-left"></i> Returns policy</a></nav><a href="/cart.html" class="mob-nav-cart"><span aria-hidden="true">🛒</span> View Your Cart <span class="cart-count" data-cart-count>0</span><span style="margin-left:auto;font-size:12px">Open →</span></a><a href="https://wa.me/260979603741?text=Hi%21%20I%20want%20to%20order%20from%20PhoneYa2." target="_blank" rel="noopener" class="mob-nav-wa"><i class="fa-brands fa-whatsapp"></i> Order on WhatsApp</a></div>';
if(!drawer&&btn){drawer=document.createElement('div');document.body.appendChild(drawer);}
if(drawer){
 drawer.className='mob-nav';drawer.id='mob-nav';drawer.setAttribute('role','dialog');drawer.setAttribute('aria-modal','true');drawer.setAttribute('aria-label','PhoneYa2 navigation');drawer.setAttribute('aria-hidden','true');drawer.innerHTML=menuMarkup;
 if(btn){btn.setAttribute('aria-controls','mob-nav');btn.setAttribute('aria-expanded','false');btn.setAttribute('aria-label','Open menu');}
}
function closeMenu(){if(!drawer)return;drawer.classList.remove('open');drawer.setAttribute('aria-hidden','true');body.classList.remove('py2-menu-open');if(btn){btn.setAttribute('aria-expanded','false');btn.setAttribute('aria-label','Open menu');const i=btn.querySelector('i');if(i)i.className='fa-solid fa-bars';}}
function openMenu(){if(!drawer)return;drawer.classList.add('open');drawer.setAttribute('aria-hidden','false');body.classList.add('py2-menu-open');if(btn){btn.setAttribute('aria-expanded','true');btn.setAttribute('aria-label','Close menu');const i=btn.querySelector('i');if(i)i.className='fa-solid fa-xmark';}const input=drawer.querySelector('#py2-menu-search-input');if(input){const main=document.querySelector('body>.top-header .header-search input,body>.top-header #main-search');if(main&&main.value)input.value=main.value;}}
if(btn){btn.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();if(drawer&&drawer.classList.contains('open'))closeMenu();else openMenu();},true);}
document.addEventListener('click',e=>{if(!drawer)return;if(e.target.closest('[data-menu-close]')){e.preventDefault();closeMenu();return;}if(e.target===drawer)closeMenu();},true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&drawer&&drawer.classList.contains('open')){closeMenu();btn&&btn.focus();}});
if(drawer)drawer.addEventListener('click',e=>{const a=e.target.closest('a[href]');if(a)closeMenu();});

function runSearch(value){const q=String(value||'').trim();if(!q){const input=drawer&&drawer.querySelector('#py2-menu-search-input');if(input){input.focus();input.setCustomValidity('Enter a product name to search.');input.reportValidity();input.addEventListener('input',()=>input.setCustomValidity(''),{once:true});}return;}window.location.href='/shop.html?q='+encodeURIComponent(q);}
document.addEventListener('submit',e=>{const form=e.target;if(form.matches('.py2-menu-search')){e.preventDefault();runSearch(form.querySelector('input')?.value);return;}if(form.matches('.header-search form,[role="search"].header-search')){e.preventDefault();runSearch(form.querySelector('input')?.value);}},true);
document.addEventListener('click',e=>{const button=e.target.closest('.header-search button, .header-search [type="submit"]');if(button){const area=button.closest('.header-search');const input=area&&area.querySelector('input');if(input){e.preventDefault();e.stopImmediatePropagation();runSearch(input.value);}}},true);
document.addEventListener('keydown',e=>{if(e.key!=='Enter')return;const input=e.target;if(input.matches('.header-search input, #main-search, #mob-search, #py2-menu-search-input')){e.preventDefault();e.stopImmediatePropagation();runSearch(input.value);}});
/* Dynamic product categories: keep category navigation in sync across every public page. */
(async function(){
 const nav=document.querySelector('body.shop-page>.cat-nav .cat-nav-inner');
 if(!nav)return;
 try{
  const response=await fetch('/content/product-categories/index.json');
  if(!response.ok)return;
  const categories=await response.json();
  if(!Array.isArray(categories)||!categories.length)return;
  const active=new URLSearchParams(location.search).get('cat')||'all';
  nav.innerHTML='';
  const add=(href,label,icon,slug)=>{const a=document.createElement('a');a.href=href;a.className='cat-nav-item'+(slug===active?' active':'');const i=document.createElement('i');i.className=icon||'fa-solid fa-box';i.setAttribute('aria-hidden','true');a.append(i,document.createTextNode(' '+label));nav.appendChild(a);};
  add('/shop.html?cat=all','All Products','fa-solid fa-store','all');
  categories.filter(x=>x&&x.slug&&x.active!==false).forEach(x=>add('/shop.html?cat='+encodeURIComponent(x.slug),x.title||x.slug,x.icon||'fa-solid fa-box',x.slug));
  add('/about.html','About Us','fa-solid fa-circle-info','');
 }catch(_){}
})();
const query=new URLSearchParams(location.search).get('q');
if(query){document.querySelectorAll('body>.top-header .header-search input, #main-search').forEach(i=>{i.value=query;});}
/* Shared sitewide background and professional button polish. */
(function(){if(!document.querySelector('link[data-py2-sitewide-polish]')){var polish=document.createElement('link');polish.rel='stylesheet';polish.href='/sitewide-polish.css?v=20261015-center3';polish.setAttribute('data-py2-sitewide-polish','');document.head.appendChild(polish)}
/* Public seasonal storefront theme, controlled from Command Centre. */
(function(){if(document.querySelector('script[data-py2-seasonal-theme]'))return;var s=document.createElement('script');s.src='/seasonal-theme.js?v=20261029-premium1';s.defer=true;s.setAttribute('data-py2-seasonal-theme','');document.body.appendChild(s)})();
})();
/* Contextual, dismissible smart help is shared across public site pages. */
(function(){if(document.querySelector('link[data-py2-smart-guide]'))return;var css=document.createElement('link');css.rel='stylesheet';css.href='/smart-guide.css?v=20261015-center2';css.setAttribute('data-py2-smart-guide','');document.head.appendChild(css);var js=document.createElement('script');js.src='/smart-guide.js?v=20261015-glow3';js.defer=true;document.body.appendChild(js)})();

/* Final authority layer: page styles and legacy header rules must never override this shared header. */
(function enforceSharedHeader(){
 const bar=document.querySelector('body>.top-header'),inner=bar&&bar.querySelector('.top-header-inner');
 if(!bar||!inner)return;
 const apply=()=>{
  bar.style.setProperty('position','fixed','important');
  bar.style.setProperty('top','0','important');
  bar.style.setProperty('left','0','important');
  bar.style.setProperty('right','0','important');
  bar.style.setProperty('width','100%','important');
  bar.style.setProperty('z-index','5000','important');
  bar.style.setProperty('transform','none','important');
  bar.style.setProperty('margin-top','0','important');
  const h=Math.ceil(bar.getBoundingClientRect().height)||68;
  document.body.style.setProperty('padding-top',h+'px','important');
  document.documentElement.style.setProperty('--py2-header-height',h+'px');
  const bell=inner.querySelector('.py2-notify-wrap');
  if(bell){
   bell.style.setProperty('display','flex','important');
   bell.style.setProperty('visibility','visible','important');
   bell.style.setProperty('opacity','1','important');
   bell.style.setProperty('order','5','important');
   bell.style.setProperty('flex','0 0 42px','important');
  }
 };
 const style=document.createElement('style');
 style.id='py2-shared-header-final-authority';
 style.textContent='body>div.top-header,body>.top-header{position:fixed!important;top:0!important;left:0!important;right:0!important;inset:0 0 auto 0!important;width:100%!important;z-index:5000!important;transform:none!important;margin:0!important}body>.top-header>.top-header-inner{display:flex!important;align-items:center!important;flex-wrap:nowrap!important}body>.top-header .py2-notify-wrap{display:flex!important;visibility:visible!important;opacity:1!important;position:relative!important;flex:0 0 42px!important;width:42px!important;min-width:42px!important;order:5!important;z-index:5002!important}body>.top-header .py2-notify-bell{display:inline-flex!important;visibility:visible!important;opacity:1!important;width:42px!important;height:42px!important;align-items:center!important;justify-content:center!important}body>.top-header .py2-notify-panel{z-index:6000!important}@media(max-width:620px){body>.top-header .py2-notify-wrap{flex-basis:36px!important;width:36px!important;min-width:36px!important}body>.top-header .py2-notify-bell{width:36px!important;height:36px!important}}';
 document.head.appendChild(style);
 apply();
 window.addEventListener('resize',apply,{passive:true});
 if('ResizeObserver'in window){const ro=new ResizeObserver(apply);ro.observe(bar);ro.observe(inner);}
})();
})();