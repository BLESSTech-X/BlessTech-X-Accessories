const JSON_HEADERS={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
const OWNER="BLESSTech-X",REPO="BlessTech-X-Accessories",BRANCH="main";
const DIRS=new Set(["content/products","content/blog"]);
const FILES=new Set(["content/settings/homepage.json"]);
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});}
function allowedPath(value,allowDirectory=false){
 const p=String(value||"").replace(/^\/+|\/+$/g,"");
 if(FILES.has(p))return p;
 for(const dir of DIRS){
  if(allowDirectory&&p===dir)return p;
  if(p.startsWith(dir+"/")&&/^[a-z0-9][a-z0-9-]{0,100}\.md$/i.test(p.slice(dir.length+1)))return p;
 }
 return null;
}
function githubConfig(env){
 const token=env.GITHUB_FINE_GRAINED_TOKEN||env.PHONEYA2_GITHUB_TOKEN||env.GITHUB_TOKEN;
 if(!token)throw new Error("GitHub publishing is not configured. Add GITHUB_FINE_GRAINED_TOKEN (or PHONEYA2_GITHUB_TOKEN) as a Cloudflare Pages secret.");
 return {token};
}
async function github(config,path,init={}){
 const encoded=path.split("/").map(encodeURIComponent).join("/");
 return fetch("https://api.github.com/repos/"+OWNER+"/"+REPO+"/contents/"+encoded+(init.method?"":"?ref="+BRANCH),{
  ...init,headers:{accept:"application/vnd.github+json","x-github-api-version":"2022-11-28",authorization:"Bearer "+config.token,"user-agent":"PhoneYa2-Command-Centre-CMS",...(init.headers||{})}
 });
}
function decodeBase64(value){
 const binary=atob(String(value||"").replace(/\s/g,""));
 const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
 return new TextDecoder().decode(bytes);
}
function encodeBase64(value){
 const bytes=new TextEncoder().encode(value);let binary="";
 for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));
 return btoa(binary);
}
async function admin(request,env){
 const {getAdminSession,sameOrigin}=await import("../_auth.js");
 if(!sameOrigin(request))return null;
 return getAdminSession(request,env);
}
export async function onRequest({request,env}){
 if(!await admin(request,env))return json({error:"Administrator authentication required."},401);
 try{
  const config=githubConfig(env);
  if(request.method==="GET"){
   const raw=new URL(request.url).searchParams.get("path");
   const path=allowedPath(raw,true);
   if(!path)return json({error:"This content path is not allowed."},400);
   const response=await github(config,path);
   if(response.status===404)return json({items:[],missing:true});
   if(!response.ok)throw new Error("GitHub read failed (HTTP "+response.status+").");
   const result=await response.json();
   if(Array.isArray(result))return json({items:result.filter(x=>x.type==="file").map(x=>({name:x.name,path:x.path,sha:x.sha,size:x.size})).sort((a,b)=>a.name.localeCompare(b.name))});
   if(!result||result.type!=="file")return json({error:"The requested content is not a file."},400);
   return json({path:result.path,sha:result.sha,content:decodeBase64(result.content)});
  }
  if(request.method!=="POST"&&request.method!=="PUT")return json({error:"Method not allowed."},405);
  const raw=await request.text();
  if(raw.length>2*1024*1024)return json({error:"Content is too large (2 MB maximum)."},413);
  let body;try{body=JSON.parse(raw);}catch{return json({error:"Submit valid JSON."},400);}
  const path=allowedPath(body.path,false);
  if(!path)return json({error:"This content path is not allowed."},400);
  if(typeof body.content!=="string")return json({error:"Content must be text."},400);
  if(request.method==="PUT"&&typeof body.sha!=="string")return json({error:"A current GitHub file SHA is required to update this file."},400);
  if(request.method==="POST"&&path=== "content/settings/homepage.json")return json({error:"Homepage settings already exist. Update them instead."},409);
  const payload={message:(request.method==="POST"?"Add":"Update")+" PhoneYa2 content: "+path.split("/").pop(),content:encodeBase64(body.content),branch:BRANCH};
  if(request.method==="PUT")payload.sha=body.sha;
  const response=await github(config,path,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
  if(!response.ok){const detail=await response.text();throw new Error("GitHub could not publish this content (HTTP "+response.status+"): "+detail.slice(0,220));}
  const result=await response.json();
  return json({ok:true,path,sha:result.content?.sha||null,commit:result.commit?.sha||null,branch:BRANCH,message:"Saved to GitHub main. Cloudflare Pages will publish it after the build completes."});
 }catch(error){return json({error:error?.message||"Content request failed."},500);}
}
