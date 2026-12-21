import {handleAuth,authenticate,signToken,verifyToken,jsonResponse as json} from "./auth.js";
import {handlePeople,handlePublicPeople} from "./people.js";
import {handleRequests} from "./requests.js";
import {handleMessages} from "./messages.js";
import {handleTaste} from "./taste.js";
import {forCity} from "./places.js";
import {aiStatus} from "./ai.js";
import {handleAdmin,handlePublicContent,handleNotifications} from "./admin.js";
import {allowRequest} from "./limits.js";
export {RoomHub} from "./hub.js";
const maskPhone=value=>{const n=String(value||"");return n.length>8?n.slice(0,6)+"•".repeat(Math.max(3,n.length-8))+n.slice(-2):n?"••••":"";};
const validPhone=value=>{const phone=String(value||"").trim();if(!/^\+[1-9]\d{7,14}$/.test(phone))return false;const digits=phone.slice(1);return !/^([0-9])\1+$/.test(digits)&&!/^(?:0123456789|1234567890|9876543210)$/.test(digits.slice(-10));};
const security={"X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","X-Frame-Options":"DENY","Strict-Transport-Security":"max-age=31536000","Permissions-Policy":"camera=(), microphone=(), geolocation=()","Content-Security-Policy":"default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self' https://accounts.google.com; script-src 'self' 'unsafe-inline' https://accounts.google.com https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://accounts.google.com https://oauth2.googleapis.com https://challenges.cloudflare.com wss:; frame-src https://accounts.google.com https://challenges.cloudflare.com"};
function withHeaders(response){const h=new Headers(response.headers);for(const [k,v] of Object.entries(security))h.set(k,v);return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h});}
async function retrainPython(env){
 const base=String(env.AI_SERVICE_URL||"").replace(/\/$/,""),serviceToken=String(env.AI_SERVICE_TOKEN||""),adminToken=String(env.AI_ADMIN_TOKEN||"");
 if(!base||!serviceToken||!adminToken) return json({error:"Python AI URL, service token and admin token must be configured."},503);
 const db=env.roomiematch_db;
 const [us,rs,fs,ms]=await Promise.all([
  db.prepare("SELECT id,email,data_json FROM users").all(),
  db.prepare("SELECT id,from_user,to_user,status,data_json FROM requests").all(),
  db.prepare("SELECT by_user,target_user,value FROM feedback").all(),
  db.prepare("SELECT from_user,to_user FROM messages").all()
 ]);
 const adminEmails=String(env.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean),memberRows=(us.results||[]).filter(r=>!adminEmails.includes(String(r.email||"").toLowerCase()));const users=new Map(memberRows.map(r=>{const p=JSON.parse(r.data_json||"{}");for(const k of ["email","saved","blocked","passHash","pass_hash","phone","phoneVerified","googleSub"])delete p[k];return [Number(r.id),{...p,id:Number(r.id)}];}));
 const interactions=[];
 for(const q of rs.results||[]){const from=Number(q.from_user),to=Number(q.to_user);if(!['accepted','declined'].includes(q.status))continue;const me=users.get(to),other=users.get(from);if(me&&other)interactions.push({me,other,label:q.status==='accepted'?1:0});}
 for(const f of fs.results||[]){const by=Number(f.by_user),target=Number(f.target_user);const me=users.get(by),other=users.get(target);if(me&&other)interactions.push({me,other,label:f.value==='like'?1:0});}
 const events=[];
 for(const [id,u] of users){for(const item of (JSON.parse((us.results||[]).find(x=>Number(x.id)===id).data_json||"{}").saved||[]))events.push({user:id,item:Number(item),w:1});}
 for(const q of rs.results||[]){const from=Number(q.from_user),to=Number(q.to_user);events.push({user:from,item:to,w:2});if(q.status==='accepted')events.push({user:to,item:from,w:3});}
 for(const m of ms.results||[]){const from=Number(m.from_user),to=Number(m.to_user);events.push({user:from,item:to,w:1});}
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
 try{const r=await fetch(base+"/retrain",{method:"POST",headers:{"Content-Type":"application/json","X-Service-Token":serviceToken,"X-Admin-Token":adminToken},body:JSON.stringify({interactions,events}),signal:controller.signal});const d=await r.json().catch(()=>({}));if(!r.ok)return json({error:d.error||`Python retraining request failed (${r.status}).`},r.status);return json({rows:interactions.length,events:events.length,...d},202);}catch(e){return json({error:"Could not reach the Python AI service. Check its URL and availability."},502);}finally{clearTimeout(timer);}
}
export default {async fetch(request,env){const url=new URL(request.url),path=url.pathname;try{
 if(path==="/api/health")return withHeaders(json({status:"ok",service:"RoomieMatch Cloudflare API",version:"3.3.0-cf.0",database:"D1",ai:(await aiStatus(env)).label}));
 if(path.startsWith("/api/auth/"))return withHeaders(await handleAuth(request,env,path));
 if(path.startsWith("/api/public/people")&&request.method==="GET"){if(!await allowRequest(env.roomiematch_db,request,"public-discover",60,60000))return withHeaders(json({error:"Too many public listing requests. Please slow down."},429));return withHeaders(await handlePublicPeople(request,env,path));}
 if(path==="/api/places"&&request.method==="GET")return withHeaders(json(forCity(url.searchParams.get("city"))));
 if(path==="/api/public/content"&&request.method==="GET")return withHeaders(await handlePublicContent(env));
 if(path==="/api/ai/status"&&request.method==="GET")return withHeaders(json(await aiStatus(env)));
 if(path==="/api/ws/ticket"&&request.method==="POST"){const origin=request.headers.get("Origin");if(origin&&new URL(origin).origin!==url.origin)return withHeaders(json({error:"Cross-origin request blocked."},403));const user=await authenticate(request,env);if(!user)return withHeaders(json({error:"Please log in again."},401));const profile=JSON.parse(user.data_json||"{}"),isAdmin=String(env.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).includes(String(user.email||"").toLowerCase());if(!isAdmin&&profile.termsVersion!=="2026-12-21")return withHeaders(json({error:"Accept the current Terms before connecting.",code:"TERMS_REQUIRED"},403));if(!isAdmin&&!validPhone(profile.phone))return withHeaders(json({error:"Add a valid mobile number to your profile before continuing.",code:"PHONE_REQUIRED"},403));if(!await allowRequest(env.roomiematch_db,request,"ws-ticket:"+user.id,10,60000))return withHeaders(json({error:"Too many connection attempts. Please wait."},429));const ticket=await signToken({uid:user.id,scope:"ws",nonce:crypto.randomUUID()},env.JWT_SECRET,30);return withHeaders(json({ticket}));}
 if(path==="/ws"){const ticket=url.searchParams.get("ticket"),p=await verifyToken(ticket||"",env.JWT_SECRET);if(!p||p.scope!=="ws"||!p.uid)return new Response("Unauthorized",{status:401});const stub=env.ROOM_HUB.get(env.ROOM_HUB.idFromName("roomiematch-global"));const headers=new Headers(request.headers);headers.set("x-user-id",String(p.uid));headers.set("x-ticket-id",String(p.nonce||""));return stub.fetch("https://hub.internal/connect",{headers});}
 if(path.startsWith("/api/")){const origin=request.headers.get("Origin");if(!["GET","HEAD","OPTIONS"].includes(request.method)&&origin&&new URL(origin).origin!==url.origin)return withHeaders(json({error:"Cross-origin request blocked."},403));const user=await authenticate(request,env);if(!user)return withHeaders(json({error:"Please log in again."},401));const isAdmin=String(env.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).includes(String(user.email||"").toLowerCase());const profile=JSON.parse(user.data_json||"{}");const limitRule=path.startsWith("/api/admin/")?["admin:"+user.id,90,60000]:path.startsWith("/api/messages/")&&request.method==="POST"?["message:"+user.id,30,60000]:path.endsWith("/report")&&request.method==="POST"?["report:"+user.id,5,3600000]:path==="/api/people/me/export"&&request.method==="GET"?["export:"+user.id,5,3600000]:path==="/api/people/me"&&request.method==="PUT"?["profile:"+user.id,20,3600000]:path==="/api/people"&&request.method==="GET"?["directory:"+user.id,12,60000]:/^\/api\/people\/\d+$/.test(path)&&request.method==="GET"?["detail:"+user.id,30,60000]:path==="/api/requests"&&request.method==="POST"?["request:"+user.id,20,60000]:null;if(limitRule&&!await allowRequest(env.roomiematch_db,request,limitRule[0],limitRule[1],limitRule[2]))return withHeaders(json({error:"Too many requests. Please wait and try again."},429));if(!isAdmin&&!validPhone(profile.phone)&&path!=="/api/people/me")return withHeaders(json({error:"Add a valid mobile number to your profile before continuing.",code:"PHONE_REQUIRED"},403));if(!isAdmin&&path!=="/api/people/me"&&profile.termsVersion!=="2026-12-21")return withHeaders(json({error:"Accept the current Terms and public profile disclosure before continuing.",code:"TERMS_REQUIRED"},403));let response;
  if(path.startsWith("/api/notifications"))response=await handleNotifications(request,env,path,user);
  else if(path.startsWith("/api/taste"))response=await handleTaste(request,env,path,user);
  else if(path.startsWith("/api/people"))response=await handlePeople(request,env,path,user);
  else if(path.startsWith("/api/requests"))response=await handleRequests(request,env,path,user);
  else if(path.startsWith("/api/messages"))response=await handleMessages(request,env,path,user);
  else if(path.startsWith("/api/admin")){const allowed=String(env.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);if(!allowed.includes(String(user.email||"").toLowerCase()))response=json({error:"Admins only."},403);else if(path==="/api/admin/retrain"&&request.method==="POST")response=await retrainPython(env);else response=await handleAdmin(request,env,path,user);}
  else response=json({error:"Not found"},404);return withHeaders(response);
 }
 return withHeaders(await env.ASSETS.fetch(request));
 }catch(e){console.error("RoomieMatch Worker request failed",{path,method:request.method,message:e?.message||String(e),stack:e?.stack});return withHeaders(json({error:"Server error. Please try again."},500));}},async scheduled(controller,env){const db=env.roomiematch_db;await db.prepare("CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id INTEGER, detail TEXT, created_at INTEGER NOT NULL)").run();await db.prepare("CREATE INDEX IF NOT EXISTS idx_admin_audit_created_at ON admin_audit(created_at DESC)").run();await db.prepare("DELETE FROM admin_audit WHERE created_at < ?").bind(Date.now()-30*86400000).run();}};
