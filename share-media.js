/* PhoneYa2 image-aware sharing.
   Uses the browser's native share sheet to attach the real image when supported.
   Falls back to a caption + canonical link so social platforms can build a preview. */
(function(){
 'use strict';
 const safeName=value=>String(value||'phoneya2-share').toLowerCase().replace(/[^a-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,70)||'phoneya2-share';
 async function imageFile(url,title){
  if(!url)return null;
  const response=await fetch(url,{mode:'cors',credentials:'omit',cache:'force-cache'});
  if(!response.ok)throw new Error('Image could not be fetched');
  const blob=await response.blob();
  if(!blob.size)throw new Error('Image is empty');
  const type=(blob.type||'image/jpeg').split(';')[0].toLowerCase();
  if(!/^image\/(jpeg|png|webp|gif|avif)$/.test(type))throw new Error('Unsupported image format');
  const ext=type==='image/png'?'png':type==='image/webp'?'webp':type==='image/gif'?'gif':type==='image/avif'?'avif':'jpg';
  return new File([blob],safeName(title)+'.'+ext,{type});
 }
 async function share(options){
  const o=options||{},title=String(o.title||'PhoneYa2'),text=String(o.text||''),url=String(o.url||location.href);
  let file=null;
  try{file=await imageFile(o.image,title)}catch(error){console.info('PhoneYa2 share image unavailable; sharing the link instead.',error)}
  if(file&&navigator.share&&navigator.canShare){
   try{const files=[file];if(navigator.canShare({files})) {await navigator.share({title,text,files});return {shared:true,attached:true}}}catch(error){if(error&&error.name==='AbortError')return {shared:false,cancelled:true};console.info('Native image sharing unavailable; trying link sharing.',error)}
  }
  if(navigator.share){
   try{await navigator.share({title,text,url});return {shared:true,attached:false}}catch(error){if(error&&error.name==='AbortError')return {shared:false,cancelled:true}}
  }
  const fallback=String(o.fallbackUrl||'');
  if(fallback){window.open(fallback,'_blank','noopener,noreferrer');return {shared:true,attached:false,fallback:true}}
  if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(text+'\n\n'+url);return {shared:true,copied:true}}
  return {shared:false,attached:false};
 }
 window.PhoneYa2ShareMedia={share};
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-share-post]');
  if(!button)return;
  event.preventDefault();
  if(button.dataset.shareBusy==='1')return;
  button.dataset.shareBusy='1';
  const title=button.dataset.shareTitle||'PhoneYa2 business update';
  const url=new URL(button.dataset.shareUrl||location.href,location.origin).href;
  const body=String(button.dataset.shareText||'').trim();
  const caption=(body?body+'\\n\\n':'')+'Discover this update on PhoneYa2: '+url+'\\n\\nSmart CHOICES. Better CONNECTED 💙';
  const fallbackUrl='https://wa.me/?text='+encodeURIComponent(caption);
  share({title,text:caption,url,image:button.dataset.shareImage||'',fallbackUrl})
   .catch(error=>{console.warn('PhoneYa2 post share failed:',error);window.open(fallbackUrl,'_blank','noopener,noreferrer')})
   .finally(()=>{button.dataset.shareBusy='0'});
 });
})();