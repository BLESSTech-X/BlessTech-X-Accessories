(()=>{"use strict";
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
const api=async(path,options={})=>{let r;try{r=await fetch("/api/content-studio"+(options.method?"":"?path="+encodeURIComponent(path)),{credentials:"same-origin",cache:"no-store",...options,signal:options.signal||AbortSignal.timeout(30000),headers:options.body instanceof FormData?{}:{"content-type":"application/json",...(options.headers||{})}});}catch(error){if(error.name==="TimeoutError"||error.name==="AbortError")throw Error("The content server took too long to respond. Please retry.");throw error;}const d=await r.json().catch(()=>({}));if(r.status===401){location.href="/admin/command-center.html";throw Error("Your administrator session has expired. Sign in again.");}if(!r.ok)throw Error(d.error||"Request failed ("+r.status+")");return d;};
const toast=t=>{const e=$("#studioToast");e.textContent=t;e.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>e.classList.remove("show"),3200);};
const collections={
 products:{label:"Products",dir:"content/products",create:true,delete:true,kind:"markdown",summary:d=>[d.category,d.price!==undefined?"K"+d.price:"",d.publish===false?"Draft":"Live"].filter(Boolean).join(" · ")},
 categories:{label:"Product categories",dir:"content/product-categories",create:true,delete:false,kind:"markdown",summary:d=>d.active===false?"Hidden":"Active"},
 blog:{label:"Blog & updates",dir:"content/blog",create:true,delete:true,kind:"markdown",summary:d=>[d.category,d.date,d.publish===false?"Draft":"Published"].filter(Boolean).join(" · ")},
 comments:{label:"Blog comments",dir:"content/blog-comments",create:false,delete:true,kind:"markdown",summary:d=>[d.commenter,d.status,d.post_slug].filter(Boolean).join(" · ")},
 presets:{label:"Seasonal campaign content",dir:"content/settings/seasonal-presets",create:false,delete:false,kind:"json",summary:d=>d.season_label||d.season}
};
const jsonFiles={
 homepage:{label:"Homepage",path:"content/settings/homepage.json",group:"homepage"},
 about:{label:"About page",path:"content/settings/about.json",group:"site-settings"},
 contact:{label:"Contact page",path:"content/settings/contact.json",group:"site-settings"},
 sitewide:{label:"Site-wide wording",path:"content/settings/sitewide.json",group:"site-settings"},
 recent:{label:"Recent sales notifications",path:"content/settings/recent-sales.json",group:"site-settings"},
 campaignControl:{label:"Seasonal campaign control",path:"content/settings/seasonal-campaigns.json",group:"campaigns"}
};
const groupMap={overview:"Overview",products:"Products",categories:"Product categories",blog:"Blog & updates",comments:"Blog comments",homepage:"Homepage","site-settings":"Site settings",campaigns:"Seasonal campaigns",media:"Media library"};
let state={view:"overview",records:{},previews:{},files:{},settingsData:{},current:null,media:[],mediaPromise:null,dirty:false,busy:false,modalOriginal:null,sortBy:{},filters:{}};
const yaml=()=>{if(!window.jsyaml)throw Error("The content editor could not load its YAML support. Refresh and try again.");return window.jsyaml;};
let studioSchema=null;
async function loadStudioSchema(){const r=await fetch("/admin/config.yml",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error("Could not load Decap configuration.");studioSchema=yaml().load(await r.text());}
function collectionSchema(kind){
 const rows=studioSchema?.collections||[];
 if(kind==="products")return rows.find(x=>x.name==="products")?.fields||[];
 if(kind==="categories")return rows.find(x=>x.name==="product_categories")?.fields||[];
 if(kind==="blog")return rows.find(x=>x.name==="blog_posts")?.fields||[];
 if(kind==="comments")return rows.find(x=>x.name==="blog_comments")?.fields||[];
 if(kind==="presets")return rows.find(x=>x.name==="seasonal_presets")?.fields||[];
 if(kind==="json"){const file=(rows.find(x=>x.name==="site_content")?.files||[]).find(x=>x.file===state.current?.path);return file?.fields||[];}
 return [];
}
function schemaFieldsAt(path){
 let kind=state.current?.schemaKind||(state.current?.isNew?state.current.kind:(state.current?.kind==="json"?"json":state.current?.kind));
 let fields=collectionSchema(kind);
 for(const part of path){if(typeof part==="number")continue;const f=(fields||[]).find(x=>x.name===part);fields=f?(f.fields||(f.field?[f.field]:[])):[];}
 return fields||[];
}
function schemaDefault(f){if(Object.prototype.hasOwnProperty.call(f||{},"default"))return clone(f.default);if(f?.widget==="boolean")return false;if(f?.widget==="list")return [];if(f?.widget==="object")return buildSchemaObject(f.fields||[]);if(f?.widget==="number")return 0;if(f?.widget==="other-product-setup")return {enabled:false};return "";}
function buildSchemaObject(fields){const o={};(fields||[]).forEach(f=>{if(f?.name&&f.widget!=="hidden"&&!(f.widget==="markdown"&&f.name==="body"))o[f.name]=schemaDefault(f);});return o;}
function applySchemaDefaults(obj,fields){(fields||[]).forEach(f=>{if(!f?.name||f.widget==="hidden"||(f.widget==="markdown"&&f.name==="body"))return;if(!(f.name in obj))obj[f.name]=schemaDefault(f);if(f.widget==="object"&&obj[f.name]&&typeof obj[f.name]==="object")applySchemaDefaults(obj[f.name],f.fields||[]);if(f.widget==="list"&&f.fields&&Array.isArray(obj[f.name]))obj[f.name].forEach(x=>{if(x&&typeof x==="object")applySchemaDefaults(x,f.fields);});});return obj;}
function schemaLabel(f,k){return f?.label||String(k||f?.name||"").replace(/_/g," ").replace(/\b\w/g,x=>x.toUpperCase());}
function hasRelation(fields){return (fields||[]).some(f=>f?.widget==="relation"||hasRelation(f?.fields||(f?.field?[f.field]:[])));}
function configuredSummary(view,data){
 const name={products:"products",categories:"product_categories",blog:"blog_posts",comments:"blog_comments",presets:"seasonal_presets"}[view];
 const schema=(studioSchema?.collections||[]).find(x=>x.name===name),template=schema?.summary;
 if(!template)return collections[view]?.summary(data)||"";
 return String(template).replace(/\{\{\s*(?:fields\.)?([\w.]+)\s*\}\}/g,(_,path)=>path.split(".").reduce((v,k)=>v?.[k],data)??"");
}

function markDirty(){state.dirty=true;$("#studioSaveState").innerHTML="<i style='background:#d69b42'></i> Unsaved changes";$("#studioPublishTop").textContent="Publish changes ↑";}
function clearDirty(){state.dirty=false;$("#studioSaveState").innerHTML="<i></i> All changes saved";$("#studioPublishTop").textContent="Publish changes ↑";}
function parseMarkdown(raw){const m=String(raw).match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);if(!m)return {data:{},body:String(raw)};return {data:yaml().load(m[1])||{},body:String(raw).slice(m[0].length).replace(/^\r?\n/,"")};}
function makeMarkdown(data,body){return "---\n"+yaml().dump(data,{noRefs:true,lineWidth:120,sortKeys:false})+"---\n\n"+String(body||"").replace(/^\s*\n/,"")+"\n";}
function slug(v){return String(v||"").normalize("NFKD").replace(/[^a-zA-Z0-9]+/g,"-").replace(/^-|-$/g,"").toLowerCase().slice(0,90)||"new-content";}
async function uniqueCategoryPath(title){
 const base=slug(title),rows=await loadDirectory("content/product-categories"),used=new Set(rows.map(x=>x.name.toLowerCase()));
 let candidate=base,n=2;while(used.has(candidate+".md"))candidate=base+"-"+n++;
 return "content/product-categories/"+candidate+".md";
}

async function openImageCropper(file){
 const source=URL.createObjectURL(file),img=new Image();
 try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error("This image could not be opened."));img.src=source;});}
 catch(e){URL.revokeObjectURL(source);throw e;}
 return new Promise((resolve,reject)=>{
  const overlay=document.createElement("div");overlay.className="studio-crop-overlay";
  overlay.innerHTML='<section class="studio-crop-dialog" role="dialog" aria-modal="true" aria-label="Edit image"><header><div><small>IMAGE EDITOR</small><h2>Crop and adjust image</h2><p>Drag across the image to choose the area you want to keep.</p></div><button type="button" class="studio-crop-close" aria-label="Close">×</button></header><div class="studio-crop-toolbar"><label>Crop shape <select class="studio-crop-ratio"><option value="free">Free</option><option value="1">Square · 1:1</option><option value="1.333333">Landscape · 4:3</option><option value="1.777778">Wide · 16:9</option><option value="0.75">Portrait · 3:4</option></select></label><button type="button" class="btn studio-crop-reset">Reset crop</button></div><div class="studio-crop-stage"><canvas></canvas></div><footer><span class="studio-crop-hint">Your original image stays unchanged.</span><div><button type="button" class="btn studio-crop-cancel">Cancel</button><button type="button" class="btn primary studio-crop-apply">Use this image</button></div></footer></section>';
  document.body.append(overlay);
  const canvas=$("canvas",overlay),ctx=canvas.getContext("2d"),ratio=$(".studio-crop-ratio",overlay);
  const scale=Math.min(1,760/img.naturalWidth,500/img.naturalHeight);
  canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  let rect=null,drag=null,aspect=0;
  const initial=()=>{const w=canvas.width*.8,h=canvas.height*.8;let cw=w,ch=h;if(aspect&&cw/ch>aspect)cw=ch*aspect;else if(aspect)ch=cw/aspect;rect={x:(canvas.width-cw)/2,y:(canvas.height-ch)/2,w:cw,h:ch};draw();};
  const draw=()=>{ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);if(!rect)return;ctx.save();ctx.fillStyle="rgba(5,18,32,.56)";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.clearRect(rect.x,rect.y,rect.w,rect.h);ctx.drawImage(img,rect.x/scale,rect.y/scale,rect.w/scale,rect.h/scale,rect.x,rect.y,rect.w,rect.h);ctx.strokeStyle="#fff";ctx.lineWidth=2;ctx.strokeRect(rect.x,rect.y,rect.w,rect.h);ctx.strokeStyle="rgba(255,255,255,.5)";ctx.lineWidth=1;for(let i=1;i<3;i++){ctx.beginPath();ctx.moveTo(rect.x+rect.w*i/3,rect.y);ctx.lineTo(rect.x+rect.w*i/3,rect.y+rect.h);ctx.moveTo(rect.x,rect.y+rect.h*i/3);ctx.lineTo(rect.x+rect.w,rect.y+rect.h*i/3);ctx.stroke();}ctx.fillStyle="#fff";ctx.fillRect(rect.x+rect.w-7,rect.y+rect.h-7,14,14);ctx.restore();};
  const point=e=>{const b=canvas.getBoundingClientRect();return{x:(e.clientX-b.left)*canvas.width/b.width,y:(e.clientY-b.top)*canvas.height/b.height};};
  const finish=result=>{overlay.remove();URL.revokeObjectURL(source);resolve(result);};
  const close=()=>finish(null);
  $(".studio-crop-close",overlay).onclick=close;$(".studio-crop-cancel",overlay).onclick=close;
  $(".studio-crop-reset",overlay).onclick=initial;
  ratio.onchange=()=>{aspect=ratio.value==="free"?0:Number(ratio.value);initial();};
  canvas.onpointerdown=e=>{const p=point(e);drag={x:p.x,y:p.y};rect={x:p.x,y:p.y,w:0,h:0};canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(!drag)return;const p=point(e),dx=p.x-drag.x,dy=p.y-drag.y;let w=Math.abs(dx),h=Math.abs(dy);if(aspect){if(w/h>aspect)h=w/aspect;else w=h*aspect;}const signX=dx<0?-1:1,signY=dy<0?-1:1;if(aspect){const sx=signX,sy=signY;rect={x:Math.max(0,Math.min(canvas.width,drag.x)),y:Math.max(0,Math.min(canvas.height,drag.y)),w:Math.min(w,signX>0?canvas.width-drag.x:drag.x),h:Math.min(h,signY>0?canvas.height-drag.y:drag.y)};if(rect.w/Math.max(1,rect.h)>aspect)rect.w=rect.h*aspect;else rect.h=rect.w/aspect;rect.x=sx>0?drag.x:drag.x-rect.w;rect.y=sy>0?drag.y:drag.y-rect.h;}else{rect={x:Math.min(drag.x,p.x),y:Math.min(drag.y,p.y),w:Math.min(w,canvas.width-Math.min(drag.x,p.x)),h:Math.min(h,canvas.height-Math.min(drag.y,p.y))};}draw();};
  const stop=()=>{if(drag){drag=null;if(rect.w<12||rect.h<12)initial();}};canvas.onpointerup=stop;canvas.onpointercancel=stop;
  $(".studio-crop-apply",overlay).onclick=()=>{if(!rect||rect.w<12||rect.h<12){toast("Choose an area to crop first.");return;}const out=document.createElement("canvas"),sx=img.naturalWidth/canvas.width,sy=img.naturalHeight/canvas.height;out.width=Math.max(1,Math.round(rect.w*sx));out.height=Math.max(1,Math.round(rect.h*sy));const o=out.getContext("2d");o.drawImage(img,Math.round(rect.x*sx),Math.round(rect.y*sy),out.width,out.height,0,0,out.width,out.height);out.toBlob(blob=>{if(!blob){toast("Could not prepare the cropped image.");return;}const name=(file.name.replace(/\.[^.]+$/,"")||"phoneya2-image")+"-edited.jpg";finish(new File([blob],name,{type:"image/jpeg",lastModified:Date.now()}));},"image/jpeg",.92);};
  initial();
 });
}

async function uploadContentImage(file){
 const allowed=["image/jpeg","image/png","image/webp","image/avif"];
 if(!file||!allowed.includes(file.type))throw Error("Choose a JPG, PNG, WebP or AVIF image.");
 if(file.size<1||file.size>5*1024*1024)throw Error("Images must be smaller than 5 MB.");
 const fd=new FormData();fd.append("file",file);
 let response;try{response=await fetch("/api/content-studio-upload",{method:"POST",credentials:"same-origin",body:fd,cache:"no-store",signal:AbortSignal.timeout(40000)});}
 catch(error){if(error.name==="TimeoutError"||error.name==="AbortError")throw Error("Image upload timed out. Try a smaller image or retry.");throw error;}
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(data.error||"Image upload failed (HTTP "+response.status+").");
 if(!data.url||!data.path)throw Error("The upload completed without returning an image path.");
 return data;
}
function fileTitle(path){return path.split("/").pop().replace(/\.(md|json)$/i,"").replace(/[-_]+/g," ");}
function resolveImage(value){const raw=String(value||"").trim();if(!raw)return "";if(raw.startsWith("https://")||raw.startsWith("http://")||raw.startsWith("data:"))return raw;const path=raw.startsWith("./")?raw.slice(2):raw;return path.startsWith("/")?path:"/"+path;}
function imageValue(item){if(!item||typeof item!=="object")return "";const gallery=Array.isArray(item.gallery)?item.gallery.map(x=>typeof x==="string"?x:(x?.image||x?.url||x?.src)):[];return [item.image,item.featured_image,item.bannerImage,item.popupImage,item.avatar,item.logo,item.cover,...gallery].map(resolveImage).find(Boolean)||"";}
function summary(item){return String(item?.description||item?.excerpt||item?.caption||item?.sales_hook||item?.message||item?.text||item?.role||item?.price||"").slice(0,100);}
async function loadDirectory(dir){const d=await api(dir);return (d.items||[]).map(x=>({path:x.path,name:x.name,sha:x.sha}));}
async function loadPreviews(view){
 const rows=state.records[view]||[],cache={},limit=20;
 for(let start=0;start<rows.length;start+=limit){
  const batch=rows.slice(start,start+limit);
  const results=await Promise.all(batch.map(async row=>{
   try{const file=await api(row.path);const parsed=row.path.endsWith(".json")?{data:JSON.parse(file.content||"{}")}:parseMarkdown(file.content||"");return [row.path,parsed.data||{}];}
   catch(error){console.warn("Could not load content preview",row.path,error);return [row.path,{}];}
  }));
  results.forEach(([path,data])=>cache[path]=data);
 }
 state.previews[view]=cache;
}
async function loadAll(){
 if(!studioSchema)await loadStudioSchema();
 const entries=Object.entries(collections),settings=Object.entries(jsonFiles);
 await Promise.all([
  ...entries.map(async([key,config])=>{try{state.records[key]=await loadDirectory(config.dir);}catch(error){state.records[key]=[];console.warn("Could not load",key,error);}}),
  ...settings.map(async([key,file])=>{try{state.files[key]=await api(file.path);}catch(error){state.files[key]=null;console.warn("Could not load",key,error);}})
 ]);
 if(state.view==="overview")renderOverview();
}
function setView(view){state.view=view;state.current=null;$$(".studio-view").forEach(x=>x.classList.toggle("active",x.id==="studio-view-"+view));$$(".studio-nav [data-view]").forEach(x=>x.classList.toggle("active",x.dataset.view===view));$("#studioCrumb").textContent=groupMap[view]||view;history.replaceState(null,"","#"+view);if(view==="overview")renderOverview();else if(view==="media")renderMedia();else if(view==="homepage"||view==="site-settings"||view==="campaigns")renderSettings(view);else renderCollectionAsync(view);window.scrollTo({top:0,behavior:"auto"});}
function tile(view,icon,title,desc,count){return '<button class="workspace-tile workspace-module" data-jump="'+view+'"><span class="workspace-tile-icon">'+icon+'</span><span class="workspace-tile-copy"><b>'+title+'</b><small>'+desc+'</small></span><span class="workspace-tile-count">'+(count??"›")+'</span></button>';}
function renderOverview(){const p=state.records.products||[],c=state.records.categories||[],b=state.records.blog||[];$("#studioStats").innerHTML=[[p.length,"Products","Website catalogue"],[c.length,"Categories","Product groups"],[b.length,"Blog posts","Editorial content"],[state.media.length,"Media assets","Website images"]].map(x=>'<div class="stat"><label>'+x[1]+'</label><strong>'+x[0]+'</strong><small>'+x[2]+'</small></div>').join("");$("#studioWorkspace").innerHTML=tile("products","▣","Products","Product details, pricing & galleries",p.length)+tile("categories","▦","Product categories","Shop navigation & organisation",c.length)+tile("blog","▤","Blog & updates","Articles, tips & announcements",b.length)+tile("comments","✉","Blog comments","Reader submissions & moderation",(state.records.comments||[]).length)+tile("homepage","⌂","Homepage","Hero, promotions & storefront copy","›")+tile("site-settings","⚙","Site settings","About, contact & shared wording","›")+tile("campaigns","✦","Seasonal campaigns","Campaign controls & saved seasons","›")+tile("media","▧","Media library","Upload & reuse website images",state.media.length);}
function getRecordList(view){if(view==="homepage")return [{path:jsonFiles.homepage.path,name:"Homepage"}];if(view==="site-settings")return ["about","contact","sitewide","recent"].map(k=>({path:jsonFiles[k].path,name:jsonFiles[k].label,key:k}));if(view==="campaigns")return [{path:jsonFiles.campaignControl.path,name:jsonFiles.campaignControl.label,key:"campaignControl"},...(state.records.presets||[])];return state.records[view]||[];}
function categoryKey(value){return String(value??"").normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");}
function getProductCategoryOptions(){
 const rows=state.records.categories||[],cache=state.previews.categories||[],byLabel=new Map();
 rows.forEach(row=>{
  const data=cache[row.path]||{};
  if(data.active===false)return;
  const key=row.path.split("/").pop().replace(/\.md$/i,"");
  const label=String(data.title||row.name||key).trim();
  if(!label)return;
  const item={key,label,sort:Number(data.sort_order)||100,aliases:new Set([key,categoryKey(key),categoryKey(label),label.toLowerCase()])};
  const old=byLabel.get(label.toLowerCase());
  if(!old||categoryKey(label)===key)byLabel.set(label.toLowerCase(),item);
 });
 return Array.from(byLabel.values()).sort((a,b)=>a.sort-b.sort||a.label.localeCompare(b.label));
}
function renderCollection(view){
 const root=$("#studioEditor-"+view);if(!root)return;
 const rows=getRecordList(view).slice();
 const collectionName={products:"products",categories:"product_categories",blog:"blog_posts",comments:"blog_comments"}[view];
 const sortable=(studioSchema?.collections||[]).find(x=>x.name===collectionName)?.sortable_fields||[];
 const sortBy=state.sortBy[view]||"";
 const filters=state.filters[view]||(state.filters[view]={search:"",category:""});
 const categoryOptions=view==="products"?'<option value="">All categories</option>'+getProductCategoryOptions().map(item=>'<option value="'+esc(item.key)+'"'+(filters.category===item.key?" selected":"")+'>'+esc(item.label)+'</option>').join(""):"";
 const search='<label class="studio-filter-search"><span aria-hidden="true">⌕</span><input id="studioSearch" type="search" value="'+esc(filters.search)+'" placeholder="Search products…" aria-label="Search products"></label>';
 const category=view==="products"?'<label class="studio-filter-select"><span>Category</span><select id="studioCategoryFilter" aria-label="Filter products by category">'+categoryOptions+'</select></label>':"";
 const sort=sortable.length?'<label class="studio-filter-select studio-sort-select"><span>Sort</span><select id="studioSort" aria-label="Sort content"><option value="">Default order</option>'+sortable.map(k=>'<option value="'+esc(k)+'"'+(sortBy===k?" selected":"")+'>'+esc(k.replace(/_/g," ").replace(/\\b\\w/g,x=>x.toUpperCase()))+'</option>').join("")+'</select></label>':"";
 const tools='<div class="studio-filter-panel"><div class="studio-filter-controls">'+search+category+sort+'</div><div class="studio-filter-footer"><span id="studioFilterSummary">Showing <b id="studioVisibleCount">0</b> of <b>'+rows.length+'</b> products</span><button type="button" class="studio-filter-reset" id="studioFilterReset">Clear filters</button></div></div>';
 const toolbar=view==="products"?tools:'<div class="workspace-toolbar"><span class="workspace-hint">✦ Content changes publish to GitHub main</span><div class="studio-list-tools">'+search+sort+'</div></div>';
 root.innerHTML=toolbar+'<section class="content-library"><div class="library-head"><div><h2>'+esc(groupMap[view]||view)+' <span class="library-count">'+rows.length+'</span></h2></div>'+(collections[view]?.create?'<button class="btn primary" data-new="'+view+'">＋ Add new</button>':"")+'</div><div class="visual-content-grid" id="studioCards"></div><div class="library-empty" id="studioNoMatches" hidden>No products match these filters. Try another search or clear the filters.</div></section>';
 applyCollectionFilters(view);
}
function applyCollectionFilters(view){
 const root=$("#studioCards");if(!root)return;
 const filters=state.filters[view]||{search:"",category:""};
 let rows=getRecordList(view).slice();
 const cache=state.previews[view]||{};
 const categories=getProductCategoryOptions();
 const selected=categories.find(item=>item.key===filters.category);
 const selectedAliases=selected?selected.aliases:new Set();
 if(view==="products"&&filters.category){
  rows=rows.filter(row=>{
   const raw=String(cache[row.path]?.category??"").trim();
   const data=cache[row.path]||{};
   const normalized=categoryKey(raw);
   const aliases=[raw.toLowerCase(),normalized,normalized.replace(/s$/,""),normalized+"s"];
   const targets=[...selectedAliases].flatMap(alias=>[alias,categoryKey(alias),categoryKey(alias).replace(/s$/,""),categoryKey(alias)+"s"]);
   return aliases.some(alias=>targets.includes(alias));
  });
 }
 if(filters.search){
  const query=filters.search.trim().toLocaleLowerCase();
  rows=rows.filter(row=>{
   const data=cache[row.path]||{};
   const searchable=[row.name,row.path,...Object.values(data).flatMap(value=>typeof value==="string"||typeof value==="number"?[String(value)]:Array.isArray(value)?value.map(x=>typeof x==="object"?JSON.stringify(x):String(x)):[])].join(" ").toLocaleLowerCase();
   return searchable.includes(query);
  });
 }
 const sortBy=state.sortBy[view]||"";
 if(sortBy)rows.sort((a,b)=>{const av=cache[a.path]?.[sortBy]??"",bv=cache[b.path]?.[sortBy]??"";return typeof av==="number"&&typeof bv==="number"?av-bv:String(av).localeCompare(String(bv),undefined,{numeric:true,sensitivity:"base"});});
 root.innerHTML=rows.map((row,i)=>card(row,cache[row.path]||null,i,view)).join("");
 const count=$("#studioVisibleCount");if(count)count.textContent=rows.length;
 const noMatches=$("#studioNoMatches");if(noMatches)noMatches.hidden=rows.length>0;
 const reset=$("#studioFilterReset");if(reset)reset.disabled=!(filters.search||filters.category);
 const summary=$("#studioFilterSummary");if(summary)summary.innerHTML='Showing <b>'+rows.length+'</b> of <b>'+getRecordList(view).length+'</b> products';
}
function card(r,data,i,view){
 const d=data||{},title=d.title||d.season_label||d.commenter||r.name||fileTitle(r.path),img=imageValue(d),status=d.publish===false||d.status==="pending"?"draft":"live",description=configuredSummary(view,d)||summary(d)||collections[view]?.summary(d)||"Select to edit";
 const thumb=img?'<img loading="lazy" decoding="async" src="'+esc(img)+'" alt="'+esc(title)+'" onerror="this.remove()">':(view==="products"?"▣":view==="blog"?"▤":"✦");
 const full=img?'<img loading="lazy" decoding="async" src="'+esc(img)+'" alt="'+esc(title)+'" onerror="this.remove()">':(view==="products"?"▣":view==="blog"?"▤":"✦");
 return '<details class="visual-content-card visual-content-disclosure"><summary class="visual-card-summary"><span class="visual-card-summary-media '+(!img?"no-image":"")+'">'+thumb+'</span><span class="visual-card-summary-copy"><span class="visual-card-meta"><span>'+String(i+1).padStart(2,"0")+'</span><span class="content-status '+status+'">'+esc(d.status||(d.publish===false?"Draft":"Content"))+'</span></span><h3>'+esc(title)+'</h3><p>'+esc(description)+'</p></span></summary><div class="visual-card-media '+(!img?"no-image":"")+'">'+full+'</div><div class="visual-card-body"><div class="visual-card-meta"><span>'+String(i+1).padStart(2,"0")+'</span><span class="content-status '+status+'">'+esc(d.status||(d.publish===false?"Draft":"Content"))+'</span></div><h3>'+esc(title)+'</h3><p>'+esc(description)+'</p><div class="visual-card-foot"><button class="btn small" data-open-path="'+esc(r.path)+'" data-view-kind="'+view+'">Edit ✎</button>'+(collections[view]?.delete?'<button class="btn small danger" data-delete-path="'+esc(r.path)+'" data-delete-sha="'+esc(r.sha)+'">Delete</button>':"")+'<span class="visual-card-order">GitHub</span></div></div></details>';
}
async function readRecord(path,kind){const d=await api(path);const isJson=path.endsWith(".json");let parsed;if(isJson)parsed={data:JSON.parse(d.content),body:""};else parsed=parseMarkdown(d.content);state.current={path,sha:d.sha,kind:isJson?"json":kind,schemaKind:kind,data:parsed.data,body:parsed.body,isNew:false};openEditor();}
async function newRecord(view){
 const kind=view==="products"?"products":view==="categories"?"categories":"blog",data=buildSchemaObject(collectionSchema(kind));
 if(kind==="products"){data.date_added=new Date().toISOString();data.stock=0;data.price=0;data.publish=true;data.visibility={shop:true,search:true,homepage:false,featured:false,offers:false,blog:false,community:false,agents:false};}
 if(kind==="blog"){data.date=new Date().toISOString();data.author="PhoneYa2";data.category="Buying Guides";data.publish=false;}
 state.current={path:"",sha:null,kind,schemaKind:kind,data,body:"",isNew:true};openEditor();
}
function ensureModal(){let m=$("#studioItemModal");if(m)return m;m=document.createElement("div");m.id="studioItemModal";m.className="item-modal";m.hidden=true;m.innerHTML='<div class="item-modal-backdrop"></div><section class="item-modal-card" role="dialog" aria-modal="true"><header class="item-modal-head"><div><span class="item-modal-kicker">PHONEYA2 CONTENT EDITOR</span><h2 id="studioModalTitle">Edit content</h2></div><button class="item-modal-close" type="button">×</button></header><div class="item-modal-content" id="studioModalContent"></div><footer class="item-modal-foot"><button class="btn" type="button" id="studioModalCancel">Cancel</button><button class="btn primary" type="button" id="studioModalSave">Save item</button></footer></section>';document.body.append(m);return m;}
function inputControl(key,value,path,target,field){
 field=field||{};const widget=field.widget||(typeof value==="boolean"?"boolean":typeof value==="number"?"number":"string");
 const wrap=document.createElement("div");wrap.className="field";if(["text","markdown","image","relation","other-product-setup"].includes(widget))wrap.classList.add("full");
 const label=document.createElement("label");label.textContent=schemaLabel(field,key);wrap.append(label);
 const hint=field.hint||field.description||"";let input;
 const update=v=>setAt(path,v,target);
 if(widget==="hidden")return wrap;
 if(widget==="boolean"){const row=document.createElement("div");row.className="checkfield";input=document.createElement("input");input.type="checkbox";input.checked=!!value;const status=document.createElement("span");status.textContent=input.checked?"Enabled":"Disabled";input.onchange=()=>{update(input.checked);status.textContent=input.checked?"Enabled":"Disabled";};row.append(input,status);wrap.append(row);}
 else if(["select","relation","category-select"].includes(widget)){
  input=document.createElement("select");const empty=document.createElement("option");empty.value="";empty.textContent=widget==="relation"?"Choose a product":"Select an option";input.append(empty);
  let opts=field.options||[];
  if(widget==="relation"){const display=field.display_fields||["title"];opts=(state.records.products||[]).map(r=>{const d=(state.previews.products||{})[r.path]||{},value=r.path.split("/").pop().replace(/\.md$/i,""),parts=display.map(k=>k==="price"&&d.price!==undefined?"K"+d.price:(d[k]??"")).filter(Boolean);return {value,label:parts.join(" · ")||d.title||fileTitle(r.path)};});}
  opts.forEach(x=>{const o=document.createElement("option");o.value=typeof x==="object"?x.value:x;o.textContent=typeof x==="object"?(x.label||x.value):x;input.append(o);});
  if(widget==="relation"){
   const search=document.createElement("input");search.type="search";search.placeholder="Search products by name, price or category…";search.className="relation-search";search.setAttribute("aria-label","Search related products");wrap.append(search);
   search.addEventListener("input",()=>{const q=search.value.trim().toLowerCase();Array.from(input.options).forEach((o,i)=>{if(i===0)return;o.hidden=!!q&&!o.textContent.toLowerCase().includes(q);});});
  }
  if(widget==="category-select"){
   const note=document.createElement("small");note.className="field-hint";const actions=document.createElement("div");actions.className="field-actions";
   const add=document.createElement("button");add.type="button";add.className="btn small primary";add.textContent="＋ Add new category";
   add.onclick=async()=>{const title=prompt("Enter the new product category name:");if(!title||!title.trim())return;const clean=title.trim(),base=slug(clean);add.disabled=true;add.textContent="Creating…";note.textContent="Saving the new category to the website repository…";try{const data={title:clean,icon:"",description:"",sort_order:100,active:true},content=makeMarkdown(data,"");let categorySlug=base,path="content/product-categories/"+categorySlug+".md";try{await api(path,{method:"POST",body:JSON.stringify({path,content})});}catch(first){if(!/HTTP 422|already exists|sha/i.test(first.message))throw first;categorySlug=base+"-"+Date.now().toString(36);path="content/product-categories/"+categorySlug+".md";await api(path,{method:"POST",body:JSON.stringify({path,content})});}input.querySelectorAll("option").forEach(o=>{if(o.value===categorySlug)o.remove();});const opt=document.createElement("option");opt.value=categorySlug;opt.textContent=clean;input.append(opt);input.value=opt.value;update(opt.value);state.previews.categories=null;note.textContent="Category saved to GitHub main. It will appear in the live shop after the site rebuilds.";toast("Category created.");loadDirectory("content/product-categories").then(rows=>{state.records.categories=rows;}).catch(err=>console.warn("Category list refresh failed:",err));}catch(e){note.textContent="Category could not be created: "+e.message;toast("Could not create category: "+e.message);}finally{add.disabled=false;add.textContent="＋ Add new category";}};
   const refresh=document.createElement("button");refresh.type="button";refresh.className="btn small";refresh.textContent="Refresh categories";
   const load=async()=>{try{const r=await fetch("/content/product-categories/index.json",{cache:"no-store"});if(!r.ok)throw Error("Category index is not published yet.");const rows=await r.json();input.querySelectorAll("option:not(:first-child)").forEach(o=>o.remove());rows.filter(x=>x?.slug&&x.active!==false).forEach(x=>{const o=document.createElement("option");o.value=x.slug;o.textContent=x.title||x.slug;input.append(o);});note.textContent="Categories are loaded from Product Categories. Create or edit categories in the Product Categories section.";input.value=value||"";}catch(e){const fallback=[["case","Phone Cases"],["charger","Chargers"],["cable","Cables"],["earphone","Earphones & Headsets"],["powerbank","Power Banks"],["protector","Screen Protectors"],["phone","Phones"],["watch","Watches & Smartwatches"],["accessory","Other Phone Accessories"],["other","Other / Miscellaneous"],["perfumes","Perfumes"]];fallback.forEach(([v,t])=>{const o=document.createElement("option");o.value=v;o.textContent=t;input.append(o);});input.value=value||"";note.textContent="Using the built-in category list. Refresh after publishing new categories.";}};refresh.onclick=load;actions.append(add,refresh);wrap.append(input,actions,note);load();
  }else{input.value=value??"";wrap.append(input);}
  input.addEventListener("change",()=>update(input.value));
 }else if(widget==="image"){
  input=document.createElement("input");input.type="text";input.value=value||"";input.placeholder="Image path or URL";
  const preview=document.createElement("img");preview.className="image-preview";preview.alt="Image preview";preview.src=resolveImage(value);preview.hidden=!value;preview.onerror=()=>preview.hidden=true;
  input.oninput=()=>{update(input.value);preview.src=resolveImage(input.value);preview.hidden=!input.value;};wrap.append(input,preview);
  const actions=document.createElement("div");actions.className="image-manager";const upload=document.createElement("button");upload.type="button";upload.className="image-manager-upload";upload.textContent="↑ Upload image";const browse=document.createElement("button");browse.type="button";browse.className="image-manager-library";browse.textContent="▦ Browse media library";const picker=document.createElement("input");picker.type="file";picker.accept="image/jpeg,image/png,image/webp,image/avif";picker.hidden=true;
  const uploadStatus=document.createElement("small");uploadStatus.className="field-hint";uploadStatus.setAttribute("role","status");const setImage=(url,previewUrl)=>{input.value=url;update(url);preview.src=previewUrl||resolveImage(url);preview.hidden=!url;};upload.onclick=()=>picker.click();picker.onchange=async()=>{const file=picker.files?.[0];if(!file)return;upload.disabled=true;upload.textContent="Uploading…";uploadStatus.textContent="Sending image to PhoneYa2…";try{const cropped=await openImageCropper(file);if(!cropped)return;const d=await uploadContentImage(cropped);setImage(d.url,d.previewUrl);state.media=[];uploadStatus.textContent="Image uploaded and preview ready. Save the content item to keep this image.";toast("Image uploaded and selected.");}catch(e){uploadStatus.textContent="Upload failed: "+e.message;toast("Image upload failed: "+e.message);}finally{upload.disabled=false;upload.textContent="↑ Upload image";picker.value="";}};
  browse.onclick=async()=>{let panel=wrap.querySelector(".image-picker-panel");if(panel){panel.remove();return;}panel=document.createElement("div");panel.className="image-picker-panel";panel.textContent="Loading media…";wrap.append(panel);try{await loadMedia(true);panel.innerHTML=state.media.length?'<div class="image-picker-grid">'+state.media.map(m=>'<button type="button" class="image-picker-option" data-select-media="'+esc(m.url)+'"><img src="'+esc(m.previewUrl||m.url)+'" alt=""><small>'+esc(m.filename)+'</small></button>').join("")+'</div>':'<div class="empty">No images uploaded yet.</div>';}catch(e){panel.textContent=e.message;}};
  actions.append(upload,browse,picker);wrap.append(actions,uploadStatus);
 }else if(widget==="datetime"||widget==="date"){
  input=document.createElement("input");input.type=field.date_format&&!field.time_format?"date":"datetime-local";const v=String(value||"");input.value=v?(input.type==="date"?v.slice(0,10):v.slice(0,16)):"";input.onchange=()=>update(input.value?(input.type==="date"?input.value:new Date(input.value).toISOString()):"");wrap.append(input);
 }else if(widget==="number"){
  input=document.createElement("input");input.type="number";input.value=value??field.default??0;if(field.min!==undefined)input.min=field.min;if(field.max!==undefined)input.max=field.max;if(field.step!==undefined)input.step=field.step;input.oninput=()=>update(input.value===""?"":Number(input.value));wrap.append(input);
 }else{
  const multiline=widget==="text"||widget==="markdown"||(typeof value==="string"&&(value.length>100||/description|body|excerpt|message|text|details|subtitle|answer|comment|bio|caption|note|terms/i.test(key)));
  input=document.createElement(multiline?"textarea":"input");if(!multiline)input.type="text";input.value=value??"";if(multiline){input.rows=4;wrap.classList.add("full");}input.oninput=()=>update(input.value);wrap.append(input);
 }
 if(path[0]==="products"&&key==="stock"){const c=wrap.querySelector("input,select,textarea");if(c){c.disabled=true;c.title="Stock is managed in the main Command Centre inventory workspace.";}}
 if(field.required===true){const c=wrap.querySelector("input,select,textarea");if(c)c.required=true;label.textContent+=" *";}
 if(hint){const n=document.createElement("small");n.className="field-hint";n.textContent=hint;wrap.append(n);}
 return wrap;
}
function validateFields(root){const invalid=root?.querySelector(":invalid:not(:disabled)");if(invalid){invalid.reportValidity?.();invalid.focus?.();return false;}return true;}
function setAt(path,value,target=state.editTarget||state.current?.data){if(!target)return;let ref=target;for(let i=0;i<path.length-1;i++)ref=ref[path[i]];ref[path[path.length-1]]=value;markDirty();}
function renderObject(obj,path,root,target=state.editTarget||state.current?.data,fieldsOverride){
 const fields=fieldsOverride||schemaFieldsAt(path),grid=document.createElement("div");grid.className="field-grid";const seen=new Set();
 (fields||[]).forEach(f=>{
  if(!f?.name)return;const k=f.name;seen.add(k);if(f.widget==="hidden"||(f.widget==="markdown"&&k==="body"))return;if(!(k in obj))obj[k]=schemaDefault(f);const v=obj[k],p=path.concat(k);
  if(f.widget==="other-product-setup"){
   if(!obj[k]||typeof obj[k]!=="object")obj[k]={enabled:false};const block=document.createElement("section");block.className="field full nested";
   const custom=[{name:"brand",label:"Brand",widget:"string"},{name:"variant",label:"Variant / Model",widget:"string"},{name:"size",label:"Size / Volume",widget:"string"},{name:"scent_family",label:"Scent Family",widget:"string"},{name:"concentration",label:"Fragrance Concentration",widget:"string"},{name:"scent_notes",label:"Scent Notes",widget:"text"},{name:"specifications",label:"Additional Specifications",widget:"text"}];
   const drawCustom=()=>{block.innerHTML="";const row=document.createElement("div");row.className="checkfield";const check=document.createElement("input");check.type="checkbox";check.checked=!!obj[k].enabled;const text=document.createElement("span");text.textContent="Other PhoneYa2 Product — turn on for perfumes and products outside phone accessories.";check.onchange=()=>{obj[k].enabled=check.checked;markDirty();drawCustom();};row.append(check,text);block.append(row);if(obj[k].enabled){applySchemaDefaults(obj[k],custom);renderObject(obj[k],p,block,target,custom);}};drawCustom();grid.append(block);
  }else if(f.widget==="object"){
   const block=document.createElement("section");block.className="field full nested";const h=document.createElement("b");h.textContent=schemaLabel(f,k);block.append(h);renderObject(v||{},p,block,target,f.fields||[]);grid.append(block);
  }else if(f.widget==="list"){
   if(!Array.isArray(obj[k]))obj[k]=[];const arr=obj[k],block=document.createElement("section");block.className="content-library field full";const head=document.createElement("div");head.className="library-head";const h=document.createElement("h2");h.textContent=schemaLabel(f,k)+" ";const count=document.createElement("span");count.className="library-count";count.textContent=arr.length;h.append(count);const add=document.createElement("button");add.type="button";add.className="btn primary";add.textContent="+ Add";add.onclick=()=>{const child=f.fields|| (f.field?[f.field]:[]),item=f.fields?buildSchemaObject(child):schemaDefault(f.field||{widget:"string"});arr.push(item);markDirty();if(f.fields)openArrayModal(p,arr.length-1,target,child);else if(state.current)openEditor(false);else renderSettings(state.view);};head.append(h,add);block.append(head);
   if(f.fields){const cards=document.createElement("div");cards.className="visual-content-grid";arr.forEach((item,i)=>{const name=item?.title||item?.question||item?.product||item?.commenter||item?.name||item?.value||("Entry "+(i+1)),img=imageValue(item),el=document.createElement("article");el.className="visual-content-card";el.innerHTML='<div class="visual-card-media '+(!img?"no-image":"")+'">'+(img?'<img loading="lazy" src="'+esc(img)+'" alt="">':"✦")+'</div><div class="visual-card-body"><h3>'+esc(name)+'</h3><p>'+esc(summary(item)||"Open to edit this entry.")+'</p><div class="visual-card-foot"><button class="btn small">Edit ✎</button><button class="btn small danger">Delete</button></div></div>';el.querySelector(".btn").onclick=()=>openArrayModal(p,i,target,child);el.querySelector(".danger").onclick=()=>{if(confirm("Remove this entry?")){arr.splice(i,1);markDirty();if(state.current)openEditor(false);else renderSettings(state.view);}};cards.append(el);});block.append(cards);}
   else arr.forEach((item,i)=>{const row=document.createElement("div");row.className="simple-list-row";row.append(inputControl(f.field?.name||k,item,p.concat(i),target,f.field||{label:f.label,widget:"string"}));const del=document.createElement("button");del.type="button";del.className="btn danger small";del.textContent="×";del.onclick=()=>{arr.splice(i,1);markDirty();if(state.current)openEditor(false);else renderSettings(state.view);};row.append(del);block.append(row);});
   grid.append(block);
  }else grid.append(inputControl(k,v,p,target,f));
 });
 Object.entries(obj||{}).forEach(([k,v])=>{if(seen.has(k)||k==="_comment"||k==="_id")return;if(v&&typeof v==="object"&&!Array.isArray(v)){const block=document.createElement("section");block.className="field full nested";const h=document.createElement("b");h.textContent=schemaLabel(null,k);block.append(h);renderObject(v,path.concat(k),block,target,[]);grid.append(block);}else grid.append(inputControl(k,v,path.concat(k),target,{name:k,label:schemaLabel(null,k),widget:typeof v==="boolean"?"boolean":typeof v==="number"?"number":"string"}));});
 root.append(grid);
}
async function openArrayModal(path,index,target=state.editTarget||state.current?.data,fieldsOverride){
 const arr=path.reduce((o,k)=>o[k],target),item=clone(arr[index]),modal=ensureModal(),fields=fieldsOverride||schemaFieldsAt(path);if(hasRelation(fields)&&!state.previews.products)await loadPreviews("products");applySchemaDefaults(item,fields);
 $("#studioModalTitle").textContent="Edit "+(item.title||item.question||item.product||item.name||"entry");const content=$("#studioModalContent");content.innerHTML="";renderObject(item,[],content,item,fields);
 const close=save=>{if(save){arr[index]=item;markDirty();}modal.hidden=true;if(state.current)openEditor(false);else renderSettings(state.view);};
 $("#studioModalSave").onclick=()=>{if(validateFields(content))close(true);};$("#studioModalCancel").onclick=()=>close(false);$(".item-modal-close",modal).onclick=()=>close(false);$(".item-modal-backdrop",modal).onclick=()=>close(false);modal.hidden=false;
}
async function openEditor(focus=true){const c=state.current;if(!c)return;const fields=collectionSchema(c.schemaKind||c.kind);if(hasRelation(fields)&&!state.previews.products)await loadPreviews("products");const modal=ensureModal();state.editTarget=c.data;$("#studioModalTitle").textContent=(c.isNew?"Create ":"Edit ")+(c.data.title||c.data.season_label||c.data.commenter||"website content");const content=$("#studioModalContent");content.innerHTML="";const intro=document.createElement("div");intro.className="editor-note";intro.textContent=c.kind==="products"?"Product stock is managed by the existing Inventory workspace. Stock is read-only here; all other product content is managed in this studio.":"Changes are saved directly to the website repository when you save.";content.append(intro);renderObject(c.data,[],content);if(c.kind==="blog"){const body=document.createElement("div");body.className="field full";const label=document.createElement("label");label.textContent="Article body · Markdown";const ta=document.createElement("textarea");ta.rows=15;ta.value=c.body||"";ta.addEventListener("input",()=>{c.body=ta.value;markDirty();});body.append(label,ta);content.append(body);}if(c.kind==="products"){const stock=content.querySelector('input');/* stock values are preserved; product inventory remains in the main Command Centre. */}$("#studioModalSave").onclick=async()=>{if(!validateFields(content))return;modal.hidden=true;await saveCurrent();};$("#studioModalCancel").onclick=()=>{modal.hidden=true;};$(".item-modal-close",modal).onclick=()=>{modal.hidden=true;};$(".item-modal-backdrop",modal).onclick=()=>{modal.hidden=true;};modal.hidden=false;}
async function saveCurrent(){const c=state.current;if(!c)return;try{let path=c.path,content;if(c.kind==="json")content=JSON.stringify(c.data,null,2)+"\n";else content=makeMarkdown(c.data,c.body||"");if(c.isNew){path=c.kind==="categories"?await uniqueCategoryPath(c.data.title||"new-category"):collections[c.kind].dir+"/"+slug(c.data.title||c.data.season_label||c.data.commenter)+ (collections[c.kind].kind==="json"?".json":".md");}const d=await api(path,{method:c.isNew?"POST":"PUT",body:JSON.stringify({path,content,sha:c.sha})});toast(d.message||"Saved to GitHub main.");c.path=path;c.sha=d.sha;c.isNew=false;clearDirty();await refreshCurrentList();}catch(e){toast("Save failed: "+e.message);}}
async function refreshCurrentList(){const v=state.view;if(collections[v])state.records[v]=await loadDirectory(collections[v].dir);if(v==="categories"||v==="products"){state.records.categories=await loadDirectory(collections.categories.dir);state.previews.categories=null;await loadPreviews("categories");}renderCollection(v);}
async function publish(){if(state.dirty){toast("Save the open content item to publish it to GitHub main.");return;}toast("Everything saved so far is committed to GitHub main. Cloudflare Pages will deploy automatically.");}
async function renderSettings(view){if(view==="homepage"&&!state.previews.products)await loadPreviews("products");if(view==="campaigns"&&!state.previews.presets)await loadPreviews("presets");const keys=view==="homepage"?["homepage"]:view==="site-settings"?["about","contact","sitewide","recent"]:["campaignControl","presets"];const root=$("#studioEditor-"+view);if(!root)return;root.innerHTML="";for(const key of keys){const file=jsonFiles[key];if(!file)continue;let rec=state.files[key];if(!rec){try{rec=await api(file.path);state.files[key]=rec;}catch(e){const panel=document.createElement("div");panel.className="notice";panel.textContent=file.label+": "+e.message;root.append(panel);continue;}}if(!state.settingsData)state.settingsData={};if(!state.settingsData[key])state.settingsData[key]=JSON.parse(rec.content);const data=state.settingsData[key];const section=document.createElement("section");section.className="editor-section workspace-section";const head=document.createElement("div");head.className="object-head";head.innerHTML='<h2>'+esc(file.label)+'</h2><span class="content-status live">GitHub content</span>';section.append(head);const fields=document.createElement("div");fields.className="object-fields";const temp={path:file.path,sha:rec.sha,kind:"json",schemaKind:"json",data,isNew:false};const prev=state.current;state.current=temp;state.editTarget=data;renderObject(data,[],fields,data);state.current=prev;state.editTarget=null;const save=document.createElement("div");save.className="workspace-savebar";save.innerHTML='<span>Changes to '+esc(file.label)+' will be committed to main.</span><button class="btn primary" type="button">Save changes ↑</button>';save.querySelector("button").onclick=async()=>{if(!validateFields(fields))return;const current=state.current;state.current=temp;try{const result=await api(file.path,{method:"PUT",body:JSON.stringify({path:file.path,content:JSON.stringify(data,null,2)+"\n",sha:rec.sha})});rec.sha=result.sha;state.files[key]=rec;state.settingsData[key]=data;clearDirty();toast(file.label+" saved to GitHub main.");}catch(e){toast(e.message);}finally{state.current=current;}};section.append(fields,save);root.append(section);}if(view==="campaigns"){const list=state.records.presets||[];const section=document.createElement("section");section.className="editor-section";section.innerHTML='<div class="object-head"><h2>Saved seasonal creative</h2><span class="library-count">'+list.length+'</span></div><div class="visual-content-grid">'+list.map((r,i)=>{const d=(state.previews.presets||{})[r.path]||{},title=d.season_label||fileTitle(r.path),desc=configuredSummary("presets",d)||"Seasonal campaign content preset";return '<article class="visual-content-card"><div class="visual-card-body"><h3>'+esc(title)+'</h3><p>'+esc(desc)+'</p><div class="visual-card-foot"><button class="btn small" data-open-path="'+esc(r.path)+'" data-view-kind="presets">Open & edit ✎</button></div></div></article>';}).join("")+'</div>';root.append(section);}}
async function loadMedia(){if(state.media.length)return state.media;if(state.mediaPromise)return state.mediaPromise;state.mediaPromise=(async()=>{const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),16000);try{const r=await fetch("/api/content-studio?media=1",{credentials:"same-origin",cache:"no-store",signal:controller.signal});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"Media request failed (HTTP "+r.status+").");state.media=d.items||[];return state.media;}catch(e){if(e.name==="AbortError")throw Error("The media request timed out. Please try again.");throw e;}finally{clearTimeout(timeout);state.mediaPromise=null;}})();return state.mediaPromise;}
async function renderMedia(){const grid=$("#studioMediaGrid");if(!grid)return;grid.innerHTML='<div class="loading">Loading media library…</div>';try{const items=await loadMedia();if(state.view!=="media")return;grid.innerHTML=items.length?items.map(x=>'<article class="media-card"><div class="media-thumb"><img loading="lazy" src="'+esc(x.previewUrl||x.url)+'" alt="'+esc(x.filename)+'"></div><div class="media-meta"><b>'+esc(x.filename)+'</b><small>'+esc(x.path)+'</small><div class="media-actions"><button class="btn small" data-copy-media="'+esc(x.url)+'">Copy image path</button></div></div></article>').join(""):'<div class="empty">No website images were found. Upload your first image to begin.</div>';}catch(e){if(state.view==="media")grid.innerHTML='<div class="empty">Could not load media: '+esc(e.message)+' <button class="btn small" type="button" data-retry-media>Try again</button></div>';}}
async function renderCollectionAsync(view){const root=$("#studioEditor-"+view);if(!root)return;root.innerHTML='<div class="loading">Loading '+esc(groupMap[view])+'…</div>';try{if(collections[view]&&!state.records[view]?.length){state.records[view]=await loadDirectory(collections[view].dir);}if(view==="products"||view==="categories"){state.records.categories=await loadDirectory(collections.categories.dir);state.previews.categories=null;}if(view==="products"){renderCollection(view);if(!state.previews.products)await loadPreviews("products");await loadPreviews("categories");}else{renderCollection(view);if(collections[view]&&!state.previews[view])await loadPreviews(view);}if(state.view===view)renderCollection(view);}catch(e){root.innerHTML='<div class="notice">Could not load this section: '+esc(e.message)+'</div>';}}
async function saveJsonFile(path,data,sha){const content=JSON.stringify(data,null,2)+"\n";return api(path,{method:"PUT",body:JSON.stringify({path,content,sha})});}
async function checkSession(){const r=await fetch("/api/auth",{credentials:"same-origin",cache:"no-store",signal:AbortSignal.timeout(10000)});if(!r.ok){location.href="/admin/command-center.html";return false;}const d=await r.json();return !!d.authenticated;}
document.addEventListener("click",async e=>{if(e.target.closest("[data-retry-media]")){state.media=[];renderMedia();return;}const nav=e.target.closest("[data-view]");if(nav){setView(nav.dataset.view);return;}const jump=e.target.closest("[data-jump]");if(jump){setView(jump.dataset.jump);return;}const add=e.target.closest("[data-new]");if(add){newRecord(add.dataset.new);return;}const open=e.target.closest("[data-open-path]");if(open){try{await readRecord(open.dataset.openPath,open.dataset.viewKind);}catch(err){toast(err.message);}return;}const del=e.target.closest("[data-delete-path]");if(del){if(!confirm("Delete this content item permanently?"))return;try{await api(del.dataset.deletePath,{method:"DELETE",body:JSON.stringify({path:del.dataset.deletePath,sha:del.dataset.deleteSha})});toast("Content deleted from GitHub main.");state.records[state.view]=await loadDirectory(collections[state.view].dir);state.previews[state.view]=null;renderCollection(state.view);}catch(err){toast("Delete failed: "+err.message);}return;}const choose=e.target.closest("[data-select-media]");if(choose){const url=choose.dataset.selectMedia;const input=e.target.closest(".field")?.querySelector("input,textarea");if(input){input.value=url;input.dispatchEvent(new Event("input",{bubbles:true}));const img=e.target.closest(".field")?.querySelector(".image-preview");if(img){img.src=url;img.hidden=false;}}return;}});

document.addEventListener("change",e=>{if(e.target.id==="studioSort"){state.sortBy[state.view]=e.target.value;renderCollection(state.view);}else if(e.target.id==="studioCategoryFilter"){const f=state.filters[state.view]||(state.filters[state.view]={search:"",category:""});f.category=e.target.value;applyCollectionFilters(state.view);}});document.addEventListener("click",e=>{if(e.target.closest("#studioFilterReset")){state.filters[state.view]={search:"",category:""};renderCollection(state.view);}});
document.addEventListener("input",e=>{if(e.target.id==="studioSearch"){const f=state.filters[state.view]||(state.filters[state.view]={search:"",category:""});f.search=e.target.value.trim();applyCollectionFilters(state.view);}});
document.addEventListener("change",async e=>{if(e.target.id==="studioMediaUpload"){const file=e.target.files?.[0];if(!file)return;const status=$("#studioMediaStatus");status.textContent="Uploading "+file.name+"…";try{status.textContent="Sending image to PhoneYa2…";const cropped=await openImageCropper(file);if(!cropped){status.textContent="Upload cancelled.";return;}const d=await uploadContentImage(cropped);state.media=[];status.textContent="Uploaded "+file.name+". Preview: "+(d.previewUrl||d.url);await renderMedia();toast("Image uploaded.");}catch(err){status.textContent="Upload failed: "+err.message;}e.target.value="";}});
document.addEventListener("click",async e=>{const b=e.target.closest("[data-copy-media]");if(b){const v=b.dataset.copyMedia;try{await navigator.clipboard.writeText(v);toast("Image path copied.");}catch{toast(v);}}});
$("#studioPublishTop").addEventListener("click",publish);
(async()=>{if(!await checkSession())return;try{if(!window.jsyaml)throw Error("YAML library did not load.");await loadStudioSchema();setView(location.hash.slice(1)||"overview");loadAll().catch(e=>{console.error("Studio background data load failed",e);toast("Some dashboard data could not load: "+e.message);});}catch(e){toast("Studio could not start: "+e.message);}})();

})();
