(function(){
"use strict";
function applyCustomerNavigation(signedIn){
 document.querySelectorAll("[data-customer-nav]").forEach(link=>{
  const label=link.querySelector("[data-customer-nav-label]");
  const icon=link.querySelector("i");
  if(label)label.textContent=signedIn?"PROFILE":"LOGIN";
  if(icon)icon.className=signedIn?"fa-solid fa-user-check":"fa-solid fa-right-to-bracket";
  link.setAttribute("aria-label",signedIn?"Open your PhoneYa2 profile":"Log in to your PhoneYa2 account");
 });
}
async function refreshCustomerNavigation(){
 try{
  const response=await fetch("/api/customer-auth",{headers:{accept:"application/json"},credentials:"same-origin",cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  applyCustomerNavigation(!!(response.ok&&data.authenticated&&data.customer));
 }catch(_){applyCustomerNavigation(false);}
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",refreshCustomerNavigation,{once:true});
else refreshCustomerNavigation();
window.addEventListener("pageshow",refreshCustomerNavigation);
})();
