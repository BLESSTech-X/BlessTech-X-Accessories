(function(){
"use strict";
if(new URLSearchParams(location.search).get("drawer")!=="1")return;
const overview=document.getElementById("account-analytics");
const ordersHost=document.getElementById("orders");
if(!overview||!ordersHost||document.getElementById("py2-recent-orders-preview"))return;
const preview=document.createElement("section");
preview.id="py2-recent-orders-preview";
preview.className="py2-recent-orders-preview";
preview.setAttribute("aria-labelledby","py2-recent-orders-title");
preview.innerHTML='<div class="py2-recent-orders-head"><div><span class="py2-recent-orders-kicker">YOUR SHOPPING ACTIVITY</span><h3 id="py2-recent-orders-title">Recent orders</h3><p>Your latest PhoneYa2 purchases and their current status.</p></div><button type="button" class="py2-recent-orders-all">View all orders <span aria-hidden="true">→</span></button></div><div class="py2-recent-orders-list" aria-live="polite"><div class="py2-recent-orders-empty">Your latest orders will appear here.</div></div>';
const stats=overview.querySelector(".stats-grid");
const lower=overview.querySelector(".analytics-lower");
if(lower)overview.insertBefore(preview,lower);else if(stats)stats.after(preview);else overview.appendChild(preview);
preview.querySelector(".py2-recent-orders-all").addEventListener("click",()=>{
 const item=document.querySelector('.py2-customer-menu-panel [data-screen="account-panel"]');
 if(item){item.click();return;}
 const nav=document.querySelector('.customer-dashboard-nav a[href="#account-panel"]');
 if(nav)nav.click();
});
function render(){
 const list=preview.querySelector(".py2-recent-orders-list");
 if(!list)return;
 const cards=[...ordersHost.querySelectorAll(".order")].slice(0,2);
 list.replaceChildren();
 if(!cards.length){
  const empty=document.createElement("div");
  empty.className="py2-recent-orders-empty";
  const text=ordersHost.textContent||"";
  empty.textContent=/no orders/i.test(text)?"You haven’t placed an order yet. Your purchases will appear here.":"Your latest orders are loading. They’ll appear here once available.";
  const shop=document.createElement("a");shop.href="/shop.html";shop.className="py2-recent-orders-shop";shop.textContent="Explore the shop →";
  empty.appendChild(shop);list.appendChild(empty);return;
 }
 cards.forEach(card=>{
  const clone=card.cloneNode(true);
  clone.querySelectorAll("[id]").forEach(node=>node.removeAttribute("id"));
  clone.classList.add("py2-recent-order-card");
  list.appendChild(clone);
 });
}
render();
new MutationObserver(render).observe(ordersHost,{childList:true,subtree:true});
})();
