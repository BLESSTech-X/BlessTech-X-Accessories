(()=>{"use strict";
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
const api=async(path,options={})=>{const r=await fetch("/api/content-studio"+(options.method?"":"?path="+encodeURIComponent(path)),{credentials:"same-origin",cache:"no-store",...options,headers:options.body instanceof FormData?{}:{"content-type":"application/json",...(options.headers||{})}});const d=await r.json().catch(()=>({}));if(r.status===401){location.href="/admin/command-center.html";throw Error("Your administrator session has expired. Sign in again.");}if(!r.ok)throw Error(d.error||"Request failed ("+r.status+")");return d;};
const toast=t=>{const e=$("#studioToast");e.textContent=t;e.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>e.classList.remove("show"),3200);};
const collections={
 products:{label:"Products",dir:"content/products",create:true,kind:"markdown",summary:d=>[d.category,d.price!==undefined?"K"+d.price:"",d.publish===false?"Draft":"Live"].filter(Boolean).join(" · ")},
 categories:{label:"Product categories",dir:"content/product-categories",create:true,kind:"markdown",summary:d=>d.active===false?"Hidden":"Active"},
 blog:{label:"Blog & updates",dir:"content/blog",create:true,kind:"markdown",summary:d=>[d.category,d.date,d.publish===false?"Draft":"Published"].filter(Boolean).join(" · ")},
 comments:{label:"Blog comments",dir:"content/blog-comments",create:false,kind:"markdown",summary:d=>[d.commenter,d.status,d.post_slug].filter(Boolean).join(" · ")},
 presets:{label:"Seasonal campaign content",dir:"content/settings/seasonal-presets",create:false,kind:"json",summary:d=>d.season_label||d.season}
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
let state={view:"overview",records:{},previews:{},files:{},current:null,media:[],dirty:false,busy:false,modalOriginal:null};
const yaml=()=>{if(!window.jsyaml)throw Error("The content editor could not load its YAML support. Refresh and try again.");return window.jsyaml;};
let studioSchema=null;
async function loadStudioSchema(){const r=await fetch("/admin/config.yml",{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw Error("Could not load Decap configuration.");studioSchema=yaml().load(await r.text());}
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
 let kind=state.current?.isNew?state.current.kind:(state.current?.kind==="json"?"json":state.current?.kind);
 let fields=collectionSchema(kind);
 for(const part of path){if(typeof part==="number")continue;const f=(fields||[]).find(x=>x.name===part);fields=f?(f.fields||(f.field?[f.field]:[])):[];}
 return fields||[];
}
function schemaDefault(f){if(Object.prototype.hasOwnProperty.call(f||{},"default"))return clone(f.default);if(f?.widget==="boolean")return false;if(f?.widget==="list")return [];if(f?.widget==="object")return buildSchemaObject(f.fields||[]);if(f?.widget==="number")return 0;if(f?.widget==="other-product-setup")return {enabled:false};return "";}
function buildSchemaObject(fields){const o={};(fields||[]).forEach(f=>{if(f?.name&&f.widget!=="hidden")o[f.name]=schemaDefault(f);});return o;}
function applySchemaDefaults(obj,fields){(fields||[]).forEach(f=>{if(!f?.name)return;if(!(f.name in obj))obj[f.name]=schemaDefault(f);if(f.widget==="object"&&obj[f.name]&&typeof obj[f.name]==="object")applySchemaDefaults(obj[f.name],f.fields||[]);if(f.widget==="list"&&f.fields&&Array.isArray(obj[f.name]))obj[f.name].forEach(x=>{if(x&&typeof x==="object")applySchemaDefaults(x,f.fields);});});return obj;}
function schemaLabel(f,k){return f?.label||String(k||f?.name||"").replace(/_/g," ").replace(/\b\w/g,x=>x.toUpperCase());}

function markDirty(){state.dirty=true;$("#studioSaveState").innerHTML="<i style='background:#d69b42'></i> Unsaved changes";$("#studioPublishTop").textContent="Publish changes ↑";}
function clearDirty(){state.dirty=false;$("#studioSaveState").innerHTML="<i></i> All changes saved";$("#studioPublishTop").textContent="Publish changes ↑";}
function parseMarkdown(raw){const m=String(raw).match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);if(!m)return {data:{},body:String(raw)};return {data:yaml().load(m[1])||{},body:String(raw).slice(m[0].length).replace(/^\r?\n/,"")};}
function makeMarkdown(data,body){return "---\n"+yaml().dump(data,{noRefs:true,lineWidth:120,sortKeys:false})+"---\n\n"+String(body||"").replace(/^\s*\n/,"")+"\n";}
function slug(v){return String(v||"").normalize("NFKD").replace(/[^a-zA-Z0-9]+/g,"-").replace(/^-|-$/g,"").toLowerCase().slice(0,90)||"new-content";}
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
 await loadStudioSchema();
 const entries=Object.entries(collections),settings=Object.entries(jsonFiles);
 await Promise.all([
  ...entries.map(async([key,config])=>{try{state.records[key]=await loadDirectory(config.dir);}catch(error){state.records[key]=[];console.warn("Could not load",key,error);}}),
  ...settings.map(async([key,file])=>{try{state.files[key]=await api(file.path);}catch(error){state.files[key]=null;console.warn("Could not load",key,error);}})
 ]);
 renderOverview();
 loadMedia(true).catch(error=>console.warn("Media index unavailable",error));
}
function setView(view){state.view=view;state.current=null;$$(".studio-view").forEach(x=>x.classList.toggle("active",x.id==="studio-view-"+view));$$(".studio-nav [data-view]").forEach(x=>x.classList.toggle("active",x.dataset.view===view));$("#studioCrumb").textContent=groupMap[view]||view;history.replaceState(null,"","#"+view);if(view==="overview")renderOverview();else if(view==="media")loadMedia();else if(view==="homepage"||view==="site-settings"||view==="campaigns")renderSettings(view);else renderCollectionAsync(view);window.scrollTo({top:0,behavior:"auto"});}
function tile(view,icon,title,desc,count){return '<button class="workspace-tile workspace-module" data-jump="'+view+'"><span class="workspace-tile-icon">'+icon+'</span><span class="workspace-tile-copy"><b>'+title+'</b><small>'+desc+'</small></span><span class="workspace-tile-count">'+(count??"›")+'</span></button>';}
function renderOverview(){const p=state.records.products||[],c=state.records.categories||[],b=state.records.blog||[];$("#studioStats").innerHTML=[[p.length,"Products","Website catalogue"],[c.length,"Categories","Product groups"],[b.length,"Blog posts","Editorial content"],[state.media.length,"Media assets","Website images"]].map(x=>'<div class="stat"><label>'+x[1]+'</label><strong>'+x[0]+'</strong><small>'+x[2]+'</small></div>').join("");$("#studioWorkspace").innerHTML=tile("products","▣","Products","Product details, pricing & galleries",p.length)+tile("categories","▦","Product categories","Shop navigation & organisation",c.length)+tile("blog","▤","Blog & updates","Articles, tips & announcements",b.length)+tile("comments","✉","Blog comments","Reader submissions & moderation",(state.records.comments||[]).length)+tile("homepage","⌂","Homepage","Hero, promotions & storefront copy","›")+tile("site-settings","⚙","Site settings","About, contact & shared wording","›")+tile("campaigns","✦","Seasonal campaigns","Campaign controls & saved seasons","›")+tile("media","▧","Media library","Upload & reuse website images",state.media.length);}
function getRecordList(view){if(view==="homepage")return [{path:jsonFiles.homepage.path,name:"Homepage"}];if(view==="site-settings")return ["about","contact","sitewide","recent"].map(k=>({path:jsonFiles[k].path,name:jsonFiles[k].label,key:k}));if(view==="campaigns")return [{path:jsonFiles.campaignControl.path,name:jsonFiles.campaignControl.label,key:"campaignControl"},...(state.records.presets||[])];return state.records[view]||[];}
function renderCollection(view){const root=$("#studioEditor-"+view);if(!root)return;const rows=getRecordList(view);root.innerHTML='<div class="workspace-toolbar"><span class="workspace-hint">✦ Content changes publish to GitHub main</span><div><input class="list-search" id="studioSearch" placeholder="Search '+esc(groupMap[view]||"content")+'…" style="border:1px solid #dce5ed;border-radius:7px;padding:8px 10px;font-size:10px"></div></div><section class="content-library"><div class="library-head"><div><h2>'+esc(groupMap[view]||view)+' <span class="library-count">'+rows.length+'</span></h2></div>'+(collections[view]?.create?'<button class="btn primary" data-new="'+view+'">＋ Add new</button>':"")+'</div><div class="visual-content-grid" id="studioCards">'+rows.map((r,i)=>{const loaded=state.current?.path===r.path?state.current.data:(state.previews[view]||{})[r.path]||null;return card(r,loaded,i,view);}).join("")+'</div>'+(rows.length?"":'<div class="library-empty">No entries found in this section yet.</div>')+'</section>';}
function card(r,data,i,view){
 const d=data||{},title=d.title||d.season_label||d.commenter||r.name||fileTitle(r.path),img=imageValue(d),status=d.publish===false||d.status==="pending"?"draft":"live",description=summary(d)||collections[view]?.summary(d)||"Select to edit";
 const thumb=img?'<img loading="lazy" decoding="async" src="'+esc(img)+'" alt="'+esc(title)+'" onerror="this.remove()">':(view==="products"?"▣":view==="blog"?"▤":"✦");
 const full=img?'<img loading="lazy" decoding="async" src="'+esc(img)+'" alt="'+esc(title)+'" onerror="this.remove()">':(view==="products"?"▣":view==="blog"?"▤":"✦");
 return '<details class="visual-content-card visual-content-disclosure"><summary class="visual-card-summary"><span class="visual-card-summary-media '+(!img?"no-image":"")+'">'+thumb+'</span><span class="visual-card-summary-copy"><span class="visual-card-meta"><span>'+String(i+1).padStart(2,"0")+'</span><span class="content-status '+status+'">'+esc(d.status||(d.publish===false?"Draft":"Content"))+'</span></span><h3>'+esc(title)+'</h3><p>'+esc(description)+'</p></span></summary><div class="visual-card-media '+(!img?"no-image":"")+'">'+full+'</div><div class="visual-card-body"><div class="visual-card-meta"><span>'+String(i+1).padStart(2,"0")+'</span><span class="content-status '+status+'">'+esc(d.status||(d.publish===false?"Draft":"Content"))+'</span></div><h3>'+esc(title)+'</h3><p>'+esc(description)+'</p><div class="visual-card-foot"><button class="btn small" data-open-path="'+esc(r.path)+'" data-view-kind="'+view+'">Edit ✎</button><span class="visual-card-order">GitHub</span></div></div></details>';
}
async function readRecord(path,kind){const d=await api(path);const isJson=path.endsWith(".json");let parsed;if(isJson)parsed={data:JSON.parse(d.content),body:""};else parsed=parseMarkdown(d.content);state.current={path,sha:d.sha,kind:isJson?"json":kind,data:parsed.data,body:parsed.body,isNew:false};openEditor();}
async function newRecord(view){
 const kind=view==="products"?"products":view==="categories"?"categories":"blog",data=buildSchemaObject(collectionSchema(kind));
 if(kind==="products"){data.date_added=new Date().toISOString();data.stock=0;data.price=0;data.publish=true;data.visibility={shop:true,search:true,homepage:false,featured:false,offers:false,blog:false,community:false,agents:false};}
 if(kind==="blog"){data.date=new Date().toISOString();data.author="PhoneYa2";data.category="Buying Guides";data.publish=false;}
 state.current={path:"",sha:null,kind,data,body:"",isNew:true};openEditor();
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
  if(widget==="relation"){opts=(state.records.products||[]).map(r=>({value:r.path.split("/").pop().replace(/\.md$/i,""),label:(state.previews.products||{})[r.path]?.title||fileTitle(r.path)}));}
  opts.forEach(x=>{const o=document.createElement("option");o.value=typeof x==="object"?x.value:x;o.textContent=typeof x==="object"?(x.label||x.value):x;input.append(o);});
  if(widget==="category-select"){
   const note=document.createElement("small");note.className="field-hint";const actions=document.createElement("div");actions.className="field-actions";
   const refresh=document.createElement("button");refresh.type="button";refresh.className="btn small";refresh.textContent="Refresh categories";
   const create=document.createElement("button");create.type="button";create.className="btn small";create.textContent="＋ Create category";create.onclick=()=>setView("categories");
   const load=async()=>{try{const r=await fetch("/content/product-categories/index.json",{cache:"no-store"});if(!r.ok)throw Error("Category index is not published yet.");const rows=await r.json();input.querySelectorAll("option:not(:first-child)").forEach(o=>o.remove());rows.filter(x=>x?.slug&&x.active!==false).forEach(x=>{const o=document.createElement("option");o.value=x.slug;o.textContent=x.title||x.slug;input.append(o);});input.value=value||"";note.textContent="Categories are loaded from Product Categories.";}catch(e){note.textContent=e.message;}};
   refresh.onclick=load;actions.append(refresh,create);wrap.append(input,actions,note);load();
  }else{input.value=value??"";wrap.append(input);}
  input.addEventListener("change",()=>update(input.value));
 }else if(widget==="image"){
  input=document.createElement("input");input.type="text";input.value=value||"";input.placeholder="Image path or URL";
  const preview=document.createElement("img");preview.className="image-preview";preview.alt="Image preview";preview.src=resolveImage(value);preview.hidden=!value;preview.onerror=()=>preview.hidden=true;
  input.oninput=()=>{update(input.value);preview.src=resolveImage(input.value);preview.hidden=!input.value;};wrap.append(input,preview);
  const actions=document.createElement("div");actions.className="image-manager";const upload=document.createElement("button");upload.type="button";upload.className="image-manager-upload";upload.textContent="↑ Upload image";const browse=document.createElement("button");browse.type="button";browse.className="image-manager-library";browse.textContent="▦ Browse media library";const picker=document.createElement("input");picker.type="file";picker.accept="image/jpeg,image/png,image/webp,image/avif";picker.hidden=true;
  const setImage=url=>{input.value=url;update(url);preview.src=resolveImage(url);preview.hidden=!url;};upload.onclick=()=>picker.click();picker.onchange=async()=>{const file=picker.files?.[0];if(!file)return;try{const fd=new FormData();fd.append("file",file);const r=await fetch("/api/content-studio-upload",{method:"POST",credentials:"same-origin",body:fd});const d=await r.json();if(!r.ok)throw Error(d.error||"Upload failed");setImage(d.url);state.media=[];toast("Image uploaded and selected.");}catch(e){toast(e.message);}picker.value="";};
  browse.onclick=async()=>{let panel=wrap.querySelector(".image-picker-panel");if(panel){panel.remove();return;}panel=document.createElement("div");panel.className="image-picker-panel";panel.textContent="Loading media…";wrap.append(panel);try{await loadMedia(true);panel.innerHTML=state.media.length?'<div class="image-picker-grid">'+state.media.map(m=>'<button type="button" class="image-picker-option" data-select-media="'+esc(m.url)+'"><img src="'+esc(m.url)+'" alt=""><small>'+esc(m.filename)+'</small></button>').join("")+'</div>':'<div class="empty">No images uploaded yet.</div>';}catch(e){panel.textContent=e.message;}};
  actions.append(upload,browse,picker);wrap.append(actions);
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
function setAt(path,value,target=state.editTarget||state.current?.data){if(!target)return;let ref=target;for(let i=0;i<path.length-1;i++)ref=ref[path[i]];ref[path[path.length-1]]=value;markDirty();}
function renderObject(obj,path,root,target=state.editTarget||state.current?.data,fieldsOverride){
 const fields=fieldsOverride||schemaFieldsAt(path),grid=document.createElement("div");grid.className="field-grid";const seen=new Set();
 (fields||[]).forEach(f=>{
  if(!f?.name||f.widget==="hidden")return;const k=f.name;seen.add(k);if(!(k in obj))obj[k]=schemaDefault(f);const v=obj[k],p=path.concat(k);
  if(f.widget==="other-product-setup"){
   if(!obj[k]||typeof obj[k]!=="object")obj[k]={enabled:false};const block=document.createElement("section");block.className="field full nested";
   const custom=[{name:"brand",label:"Brand",widget:"string"},{name:"variant",label:"Variant / Model",widget:"string"},{name:"size",label:"Size / Volume",widget:"string"},{name:"scent_family",label:"Scent Family",widget:"string"},{name:"concentration",label:"Fragrance Concentration",widget:"string"},{name:"scent_notes",label:"Scent Notes",widget:"text"},{name:"specifications",label:"Additional Specifications",widget:"text"}];
   const toggle=inputControl("enabled",obj[k].enabled,p.concat("enabled"),target,{label:"Other PhoneYa2 Product",widget:"boolean"});block.append(toggle);
   if(obj[k].enabled){applySchemaDefaults(obj[k],custom);renderObject(obj[k],p,block,target,custom);}grid.append(block);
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
function openArrayModal(path,index,target=state.editTarget||state.current?.data,fieldsOverride){
 const arr=path.reduce((o,k)=>o[k],target),item=clone(arr[index]),modal=ensureModal(),fields=fieldsOverride||schemaFieldsAt(path);applySchemaDefaults(item,fields);
 $("#studioModalTitle").textContent="Edit "+(item.title||item.question||item.product||item.name||"entry");const content=$("#studioModalContent");content.innerHTML="";renderObject(item,path.concat(index),content,item,fields);
 const close=save=>{if(save){arr[index]=item;markDirty();}modal.hidden=true;if(state.current)openEditor(false);else renderSettings(state.view);};
 $("#studioModalSave").onclick=()=>close(true);$("#studioModalCancel").onclick=()=>close(false);$(".item-modal-close",modal).onclick=()=>close(false);$(".item-modal-backdrop",modal).onclick=()=>close(false);modal.hidden=false;
}
function openEditor(focus=true){const c=state.current;if(!c)return;const modal=ensureModal();state.editTarget=c.data;$("#studioModalTitle").textContent=(c.isNew?"Create ":"Edit ")+(c.data.title||c.data.season_label||c.data.commenter||"website content");const content=$("#studioModalContent");content.innerHTML="";const intro=document.createElement("div");intro.className="editor-note";intro.textContent=c.kind==="products"?"Product stock is managed by the existing Inventory workspace. Stock is read-only here; all other product content is managed in this studio.":"Changes are saved directly to the website repository when you save.";content.append(intro);renderObject(c.data,[],content);if(c.kind==="blog"){const body=document.createElement("div");body.className="field full";const label=document.createElement("label");label.textContent="Article body · Markdown";const ta=document.createElement("textarea");ta.rows=15;ta.value=c.body||"";ta.addEventListener("input",()=>{c.body=ta.value;markDirty();});body.append(label,ta);content.append(body);}if(c.kind==="products"){const stock=content.querySelector('input');/* stock values are preserved; product inventory remains in the main Command Centre. */}$("#studioModalSave").onclick=async()=>{modal.hidden=true;await saveCurrent();};$("#studioModalCancel").onclick=()=>{modal.hidden=true;};$(".item-modal-close",modal).onclick=()=>{modal.hidden=true;};$(".item-modal-backdrop",modal).onclick=()=>{modal.hidden=true;};modal.hidden=false;}
async function saveCurrent(){const c=state.current;if(!c)return;try{let path=c.path,content;if(c.kind==="json")content=JSON.stringify(c.data,null,2)+"\n";else content=makeMarkdown(c.data,c.body||"");if(c.isNew){path=collections[c.kind].dir+"/"+slug(c.data.title||c.data.season_label||c.data.commenter)+ (collections[c.kind].kind==="json"?".json":".md");}const d=await api(path,{method:c.isNew?"POST":"PUT",body:JSON.stringify({path,content,sha:c.sha})});toast(d.message||"Saved to GitHub main.");c.path=path;c.sha=d.sha;c.isNew=false;clearDirty();await refreshCurrentList();}catch(e){toast("Save failed: "+e.message);}}
async function refreshCurrentList(){const v=state.view;if(collections[v])state.records[v]=await loadDirectory(collections[v].dir);renderCollection(v);}
async function publish(){if(state.dirty){toast("Save the open content item to publish it to GitHub main.");return;}toast("Everything saved so far is committed to GitHub main. Cloudflare Pages will deploy automatically.");}
async function renderSettings(view){const keys=view==="homepage"?["homepage"]:view==="site-settings"?["about","contact","sitewide","recent"]:["campaignControl","presets"];const root=$("#studioEditor-"+view);if(!root)return;root.innerHTML="";for(const key of keys){const file=jsonFiles[key];if(!file)continue;let rec=state.files[key];if(!rec){try{rec=await api(file.path);state.files[key]=rec;}catch(e){const panel=document.createElement("div");panel.className="notice";panel.textContent=file.label+": "+e.message;root.append(panel);continue;}}const data=JSON.parse(rec.content);const section=document.createElement("section");section.className="editor-section workspace-section";const head=document.createElement("div");head.className="object-head";head.innerHTML='<h2>'+esc(file.label)+'</h2><span class="content-status live">GitHub content</span>';section.append(head);const fields=document.createElement("div");fields.className="object-fields";const temp={path:file.path,sha:rec.sha,kind:"json",data,isNew:false};const prev=state.current;state.current=temp;state.editTarget=data;renderObject(data,[],fields,data);state.current=prev;state.editTarget=null;const save=document.createElement("div");save.className="workspace-savebar";save.innerHTML='<span>Changes to '+esc(file.label)+' will be committed to main.</span><button class="btn primary" type="button">Save changes ↑</button>';save.querySelector("button").onclick=async()=>{const current=state.current;state.current=temp;try{const result=await api(file.path,{method:"PUT",body:JSON.stringify({path:file.path,content:JSON.stringify(data,null,2)+"\n",sha:rec.sha})});rec.sha=result.sha;state.files[key]=rec;clearDirty();toast(file.label+" saved to GitHub main.");}catch(e){toast(e.message);}finally{state.current=current;}};section.append(fields,save);root.append(section);}if(view==="campaigns"){const list=state.records.presets||[];const section=document.createElement("section");section.className="editor-section";section.innerHTML='<div class="object-head"><h2>Saved seasonal creative</h2><span class="library-count">'+list.length+'</span></div><div class="visual-content-grid">'+list.map((r,i)=>'<article class="visual-content-card"><div class="visual-card-body"><h3>'+esc(fileTitle(r.path))+'</h3><p>Seasonal campaign content preset</p><div class="visual-card-foot"><button class="btn small" data-open-path="'+esc(r.path)+'" data-view-kind="presets">Open & edit ✎</button></div></div></article>').join("")+'</div>';root.append(section);}}
async function loadMedia(force=false){if(state.media.length&&!force)return state.media;const r=await fetch("/api/content-studio?media=1",{credentials:"same-origin",cache:"no-store"});const d=await r.json();if(!r.ok)throw Error(d.error||"Media library unavailable");state.media=d.items||[];return state.media;}
async function renderMedia(){const grid=$("#studioMediaGrid");grid.innerHTML='<div class="loading">Loading media library…</div>';try{const items=await loadMedia(true);grid.innerHTML=items.length?items.map(x=>'<article class="media-card"><div class="media-thumb"><img loading="lazy" src="'+esc(x.url)+'" alt="'+esc(x.filename)+'"></div><div class="media-meta"><b>'+esc(x.filename)+'</b><small>'+esc(x.path)+'</small><div class="media-actions"><button class="btn small" data-copy-media="'+esc(x.url)+'">Copy image path</button></div></div></article>').join(""):'<div class="empty">No uploaded images were found. Upload your first image to begin.</div>';}catch(e){grid.innerHTML='<div class="empty">Could not load media: '+esc(e.message)+'</div>';}}
async function renderCollectionAsync(view){const root=$("#studioEditor-"+view);if(!root)return;root.innerHTML='<div class="loading">Loading '+esc(groupMap[view])+'…</div>';try{if(collections[view]&&!state.records[view]?.length){state.records[view]=await loadDirectory(collections[view].dir);}renderCollection(view);if(collections[view]&&!state.previews[view]){await loadPreviews(view);if(state.view===view)renderCollection(view);}}catch(e){root.innerHTML='<div class="notice">Could not load this section: '+esc(e.message)+'</div>';}}
async function saveJsonFile(path,data,sha){const content=JSON.stringify(data,null,2)+"\n";return api(path,{method:"PUT",body:JSON.stringify({path,content,sha})});}
async function checkSession(){const r=await fetch("/api/auth",{credentials:"same-origin",cache:"no-store"});if(!r.ok){location.href="/admin/command-center.html";return false;}const d=await r.json();return !!d.authenticated;}
document.addEventListener("click",async e=>{const nav=e.target.closest("[data-view]");if(nav){setView(nav.dataset.view);return;}const jump=e.target.closest("[data-jump]");if(jump){setView(jump.dataset.jump);return;}const add=e.target.closest("[data-new]");if(add){newRecord(add.dataset.new);return;}const open=e.target.closest("[data-open-path]");if(open){try{await readRecord(open.dataset.openPath,open.dataset.viewKind);}catch(err){toast(err.message);}return;}const choose=e.target.closest("[data-select-media]");if(choose){const url=choose.dataset.selectMedia;const input=e.target.closest(".field")?.querySelector("input,textarea");if(input){input.value=url;input.dispatchEvent(new Event("input",{bubbles:true}));const img=e.target.closest(".field")?.querySelector(".image-preview");if(img){img.src=url;img.hidden=false;}}return;}});
document.addEventListener("change",async e=>{if(e.target.id==="studioMediaUpload"){const file=e.target.files?.[0];if(!file)return;const status=$("#studioMediaStatus");status.textContent="Uploading "+file.name+"…";try{const fd=new FormData();fd.append("file",file);const r=await fetch("/api/content-studio-upload",{method:"POST",credentials:"same-origin",body:fd});const d=await r.json();if(!r.ok)throw Error(d.error||"Upload failed");state.media=[];status.textContent="Uploaded "+file.name+". Image is ready to use.";await renderMedia();toast("Image uploaded.");}catch(err){status.textContent="Upload failed: "+err.message;}e.target.value="";}});
document.addEventListener("click",async e=>{const b=e.target.closest("[data-copy-media]");if(b){const v=b.dataset.copyMedia;try{await navigator.clipboard.writeText(v);toast("Image path copied.");}catch{toast(v);}}});
$("#studioPublishTop").addEventListener("click",publish);
(async()=>{if(!await checkSession())return;try{if(!window.jsyaml)throw Error("YAML library did not load.");await loadAll();setView(location.hash.slice(1)||"overview");}catch(e){toast("Studio could not start: "+e.message);}})();
})();