const JSON_HEADERS={"content-type":"application/json; charset=utf-8","cache-control":"no-store"};
function json(data,status=200){return new Response(JSON.stringify(data),{status,headers:JSON_HEADERS});}
function encodeBase64(bytes){let binary="";for(let i=0;i<bytes.length;i+=0x8000)binary+=String.fromCharCode(...bytes.subarray(i,i+0x8000));return btoa(binary);}
export async function onRequest({request,env}){
 if(request.method!=="POST")return json({error:"Method not allowed."},405);
 try{
  const {getAdminSession,sameOrigin}=await import("../_auth.js");
  if(!sameOrigin(request)||!await getAdminSession(request,env))return json({error:"Administrator authentication required."},401);
  const token=env.GITHUB_FINE_GRAINED_TOKEN||env.PHONEYA2_GITHUB_TOKEN||env.GITHUB_TOKEN;
  if(!token)return json({error:"GitHub publishing is not configured. Add GITHUB_FINE_GRAINED_TOKEN (or PHONEYA2_GITHUB_TOKEN) as a Cloudflare Pages secret."},503);
  const form=await request.formData(),file=form.get("file");
  const types={"image/jpeg":"jpg","image/png":"png","image/webp":"webp","image/avif":"avif"};
  if(!file||typeof file.arrayBuffer!=="function"||!types[file.type]||!Number.isFinite(file.size)||file.size<1||file.size>5*1024*1024)return json({error:"Choose a JPG, PNG, WebP or AVIF image up to 5 MB."},400);
  const safe=String(file.name||"image").normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g,"-").replace(/^-+|-+$/g,"").slice(0,70).replace(/\.[^.]+$/,"")||"image";
  const path="assets/images/uploads/content-studio/"+safe+"-"+Date.now()+"."+types[file.type];
  const bytes=new Uint8Array(await file.arrayBuffer());
  const response=await fetch("https://api.github.com/repos/BLESSTech-X/BlessTech-X-Accessories/contents/"+path.split("/").map(encodeURIComponent).join("/"),{
   method:"PUT",headers:{accept:"application/vnd.github+json","x-github-api-version":"2022-11-28",authorization:"Bearer "+token,"content-type":"application/json","user-agent":"PhoneYa2-Command-Centre-CMS"},
   body:JSON.stringify({message:"Upload PhoneYa2 content image: "+safe,content:encodeBase64(bytes),branch:"main"}),
   signal:AbortSignal.timeout(30000)
  });
  if(!response.ok){const detail=await response.text();throw new Error("GitHub image upload failed (HTTP "+response.status+"): "+detail.slice(0,220));}
  const result=await response.json();
  return json({ok:true,path,url:"/"+path,previewUrl:"https://raw.githubusercontent.com/BLESSTech-X/BlessTech-X-Accessories/main/"+path.split("/").map(encodeURIComponent).join("/"),commit:result.commit?.sha||null});
 }catch(error){return json({error:error?.message||"Image upload failed."},500);}
}
