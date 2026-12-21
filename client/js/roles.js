import { api, token } from "./api.js";
let admin=false, me=null;
if(token()){try{me=await api("/auth/me");admin=!!me.isAdmin;}catch{}}
function guard(){if(location.hash.slice(1).split("/")[0]==="ai-lab"&&!admin)location.hash="#taste";}
window.addEventListener("hashchange",guard);guard();
const side=document.querySelector("#side");
if(side){
 const add=()=>{const nav=side.querySelector(".topnav");if(!nav||!admin||nav.querySelector('[data-admin-link]'))return;const a=document.createElement("a");a.className="nl";a.href="/admin.html";a.dataset.adminLink="1";a.innerHTML='<span aria-hidden="true">⌘</span><span>Admin</span>';nav.append(a);};
 new MutationObserver(add).observe(side,{childList:true,subtree:true});add();
}
const app=document.querySelector("#app");
if(app)new MutationObserver(()=>{
 const p=location.hash.slice(1).split("/")[0];if(p!=="taste")return;
 const learn=document.querySelector("#tl-learn");if(!learn||document.querySelector("#rm-interests"))return;
 const panel=document.createElement("section");panel.className="pan";panel.id="rm-interests";panel.style.marginTop="16px";panel.innerHTML='<h3 style="margin-top:0">Your roommate interests</h3><p class="mu">Add interests that help describe the home and lifestyle you are looking for. These are private to your profile and can be changed anytime.</p><form id="rm-interest-form"><div class="row"><input name="interest" maxlength="32" placeholder="e.g. Gaming, cooking, hiking" aria-label="Add an interest"><button>Add interest</button></div></form><div id="rm-interest-tags" class="seg"></div><p class="mu" id="rm-interest-help"><small>Up to 12 interests. Keep each one short.</small></p>';
 learn.parentElement.after(panel);
 const list=panel.querySelector("#rm-interest-tags");
 const paint=items=>{list.innerHTML=items.map((x,i)=>'<button type="button" class="g sm" data-remove="'+i+'">'+x.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))+' ×</button>').join("")||'<span class="mu">No interests added yet.</span>';};
 api("/taste/interests").then(r=>{panel.dataset.items=JSON.stringify(r.interests);paint(r.interests);}).catch(e=>panel.querySelector("#rm-interest-help").textContent=e.message);
 panel.addEventListener("submit",async e=>{if(e.target.id!=="rm-interest-form")return;e.preventDefault();const input=e.target.elements.interest,items=JSON.parse(panel.dataset.items||"[]"),v=input.value.trim();if(v&&items.length<12&&!items.some(x=>x.toLowerCase()===v.toLowerCase()))items.push(v);try{const r=await api("/taste/interests","PUT",{interests:items});panel.dataset.items=JSON.stringify(r.interests);paint(r.interests);input.value="";}catch(err){panel.querySelector("#rm-interest-help").textContent=err.message;}});
 panel.addEventListener("click",async e=>{const b=e.target.closest("[data-remove]");if(!b)return;const items=JSON.parse(panel.dataset.items||"[]");items.splice(+b.dataset.remove,1);try{const r=await api("/taste/interests","PUT",{interests:items});panel.dataset.items=JSON.stringify(r.interests);paint(r.interests);}catch(err){panel.querySelector("#rm-interest-help").textContent=err.message;}});
}).observe(app,{childList:true,subtree:true});
