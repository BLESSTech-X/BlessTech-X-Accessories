/* AEmet Command Centre interaction layer: navigation, command search and responsive shell. */
(()=>{
 "use strict";
 const $=s=>document.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
 const views=[
  ["overview","Overview","Workspace","PhoneYa2 content and publishing overview."],
  ["products","Products","Catalogue","Manage product details, prices and image galleries."],
  ["categories","Product categories","Catalogue","Organise storefront categories."],
  ["blog","Blog & updates","Content","Manage articles and product updates."],
  ["comments","Blog comments","Content","Review and moderate reader comments."],
  ["homepage","Homepage","Website","Manage homepage content and promotions."],
  ["site-settings","Site settings","Website","Edit site-wide wording and contact details."],
  ["campaigns","Seasonal campaigns","Marketing","Manage seasonal campaign content and controls."],
  ["media","Media library","Content","Upload, browse and reuse website images."]
 ];
 const groups={};
 views.forEach(v=>(groups[v[2]]??=[]).push(v));
 let selected=0,filtered=[],paletteOpen=false;
 function navigate(id){const b=$('[data-view="'+id+'"]');if(b){b.click();closePalette();closeMobileNav();}}
 function addShellControls(){
  const top=$(".topbar"),crumb=$(".crumb"),side=$(".side");
  if(!top||!crumb||!side)return;
  const toggle=document.createElement("button");toggle.id="sidebarToggle";toggle.type="button";toggle.title="Toggle navigation";toggle.setAttribute("aria-label","Toggle navigation");toggle.textContent="☰";crumb.prepend(toggle);
  toggle.addEventListener("click",()=>{if(matchMedia("(max-width:720px)").matches){document.body.classList.toggle("aemet-mobile-nav-open");}else{document.body.classList.toggle("aemet-sidebar-collapsed");}});
  const overlay=document.createElement("div");overlay.id="mobileMenuOverlay";overlay.addEventListener("click",closeMobileNav);document.body.append(overlay);
  const actions=$(".top-actions");
  const command=document.createElement("button");command.id="commandOpen";command.type="button";command.className="btn";command.innerHTML='⌕ <span>Quick find</span><kbd>Ctrl K</kbd>';command.addEventListener("click",openPalette);
  actions?.prepend(command);
  $$("[data-view]").forEach(b=>{const id=b.dataset.view,v=views.find(x=>x[0]===id);if(v){b.title=v[1];b.setAttribute("aria-label",v[1]);}});
  createPalette();
 }
 function closeMobileNav(){document.body.classList.remove("aemet-mobile-nav-open");}
 function createPalette(){
  if($("#commandPalette"))return;
  const root=document.createElement("div");root.id="commandPalette";root.hidden=true;root.innerHTML='<section class="command-palette-card" role="dialog" aria-modal="true" aria-labelledby="commandPaletteTitle"><div class="command-palette-head"><div class="command-palette-kicker">PHONEYA2 · COMMAND STUDIO</div><h2 id="commandPaletteTitle">Where would you like to go?</h2><input id="commandSearch" type="search" placeholder="Search pages, content and tools…" autocomplete="off"></div><div class="command-results" id="commandResults" role="listbox"></div><div class="command-palette-foot"><span>↑ ↓ move · Enter open · Esc close</span><span>CTRL / ⌘ + K</span></div></section>';
  root.addEventListener("click",e=>{if(e.target===root)closePalette();});
  root.querySelector("#commandSearch").addEventListener("input",renderResults);
  root.querySelector("#commandSearch").addEventListener("keydown",e=>{if(e.key==="ArrowDown"){e.preventDefault();selected=Math.min(selected+1,filtered.length-1);renderResults();}else if(e.key==="ArrowUp"){e.preventDefault();selected=Math.max(0,selected-1);renderResults();}else if(e.key==="Enter"&&filtered[selected]){navigate(filtered[selected][0]);}else if(e.key==="Escape")closePalette();});
  document.body.append(root);renderResults();
 }
 function renderResults(){
  const q=($("#commandSearch")?.value||"").trim().toLowerCase(),box=$("#commandResults");if(!box)return;
  filtered=views.filter(v=>v.join(" ").toLowerCase().includes(q));selected=Math.min(selected,Math.max(0,filtered.length-1));box.replaceChildren();
  if(!filtered.length){const empty=document.createElement("div");empty.className="empty";empty.textContent="No matching destination. Try another search.";box.append(empty);return;}
  let last="";
  filtered.forEach((v,i)=>{if(v[2]!==last){const h=document.createElement("div");h.className="command-group";h.textContent=v[2];box.append(h);last=v[2];}
   const b=document.createElement("button");b.type="button";b.className="command-result";b.setAttribute("role","option");b.setAttribute("aria-selected",String(i===selected));b.innerHTML='<span><strong></strong><small></small></span><kbd>↵</kbd>';b.querySelector("strong").textContent=v[1];b.querySelector("small").textContent=v[3];b.addEventListener("click",()=>navigate(v[0]));box.append(b);
  });
 }
 function openPalette(){const root=$("#commandPalette");if(!root)return;root.hidden=false;paletteOpen=true;selected=0;document.body.classList.add("command-open");$("#commandSearch").value="";renderResults();setTimeout(()=>$("#commandSearch")?.focus(),20);}
 function closePalette(){const root=$("#commandPalette");if(root)root.hidden=true;paletteOpen=false;document.body.classList.remove("command-open");$("#commandOpen")?.focus({preventScroll:true});}
 document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();paletteOpen?closePalette():openPalette();}if(e.key==="Escape"){if(paletteOpen)closePalette();closeMobileNav();}});
 addShellControls();
 const mobile=matchMedia("(max-width:720px)");const syncLayout=()=>{if(mobile.matches)document.body.classList.remove("aemet-sidebar-collapsed");};mobile.addEventListener?.("change",syncLayout);syncLayout();
})();