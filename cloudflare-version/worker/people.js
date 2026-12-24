import {currencyForCountry,toUSD,usdValue} from "./currency.js";
import {publicUser,publicProfile,jsonResponse as json} from "./auth.js";
import {enrich,match,topTags,tags,extract,rent,moderate,analyzeWithFallback,extractWithFallback,tagsWithFallback,rentWithFallback,moderateWithFallback} from "./ai.js";
import * as places from "./places.js";
const TTL=14*86400000;
const TERMS_VERSION="2026-12-21";
const nf=()=>json({error:"Profile not found."},404);
const adminEmailSet=env=>new Set(String(env?.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean));
const isAdminAccount=(env,email)=>adminEmailSet(env).has(String(email||"").toLowerCase());
const hidden=(me,o)=> (me.blocked||[]).includes(o.id)||(o.blocked||[]).includes(me.id);
const genderCompatible=(viewer,candidate)=>!!viewer.gender&&!!candidate.gender&&viewer.gender===candidate.gender;
function rel(me,o,requests){const q=requests.filter(x=>(x.from_user===me.id&&x.to_user===o.id)||(x.from_user===o.id&&x.to_user===me.id)).sort((a,b)=>b.created_at-a.created_at)[0];if(!q)return "";if(q.status==="pending"&&Date.now()-q.created_at>TTL)return "expired";if(q.status!=="pending")return q.status;return q.from_user===me.id?"pending-out":"pending-in";}
async function getRows(db){const [u,r,f]=await Promise.all([db.prepare("SELECT id,email,data_json FROM users").all(),db.prepare("SELECT id,from_user,to_user,status,created_at,data_json FROM requests").all(),db.prepare("SELECT by_user,target_user,value FROM feedback").all()]);return {users:u.results||[],requests:r.results||[],feedback:f.results||[]};}
async function decorate(me,rows,requests,feedback,env){
 const profiles=rows.map(row=>publicProfile(row)),aiMe={...me};delete aiMe.email;delete aiMe.saved;delete aiMe.blocked;const scored=await analyzeWithFallback(env,aiMe,profiles);
 return rows.map((row,i)=>{const o=profiles[i],a=scored[i]||{},raw=a.match||match(me,o),genderBlocked=!genderCompatible(me,o),m=genderBlocked?{...raw,s:0,rank:0,block:"gender preference mismatch"}:raw,tagsOut=[...new Set([o.profession,...(a.tags||topTags(o))].filter(Boolean))].slice(0,2),f=feedback.find(x=>x.by_user===me.id&&x.target_user===o.id);return {...o,tags:tagsOut,persona:a.persona||m.persona||"",match:m,rel:rel(me,o,requests),saved:(me.saved||[]).includes(o.id),feedback:f?.value||""};});
}
async function saveProfile(db,row,p){await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(p),row.id).run();return {...row,data_json:JSON.stringify(p)};}
const clamp=(v,a,b,d)=>Math.min(b,Math.max(a,Number(v)||d));
const validPhone=value=>{const phone=String(value||"").trim();if(!/^\+[1-9]\d{7,14}$/.test(phone))return false;const digits=phone.slice(1);return !/^([0-9])\1+$/.test(digits)&&!/^(?:0123456789|1234567890|9876543210)$/.test(digits.slice(-10));};
export async function handlePeople(request,env,path,authRow){const db=env.roomiematch_db,me=publicUser(authRow),url=new URL(request.url),method=request.method;let body={};
 // Save and block are body-less POST actions from the frontend. Only parse a body
 // when the route actually consumes one; an empty POST must not fail JSON parsing.
 const bodyRequired = (method==="PUT"&&path==="/api/people/me") ||
   (method==="POST"&&(path==="/api/people/tags"||path==="/api/people/extract"||path==="/api/people/price"||/\/feedback$/.test(path)||/\/report$/.test(path)));
 if(bodyRequired){try{body=await request.json();}catch{return json({error:"Invalid request body."},400);}}
 try{
  if(path==="/api/people"&&method==="GET"){
   const {users,requests,feedback}=await getRows(db),q=url.searchParams,city=(q.get("city")||"").toLowerCase(),max=q.get("max"),type=q.get("type"),beds=q.get("beds"),furn=q.get("furn"),role=q.get("role"),saved=q.get("saved");
   const maxUsd=max?await toUSD(Number(max),me.currency||"PKR"):null;let rows=users.filter(r=>{if(r.id===me.id||isAdminAccount(env,r.email))return false;const o=publicUser(r),priv=JSON.parse(r.data_json);if(hidden(me,{...o,id:r.id})||(priv.blocked||[]).includes(me.id))return false;if(!genderCompatible(me,o))return false;if(city&&!String(o.city||"").toLowerCase().includes(city))return false;if(max&&!(usdValue(o,"min")<=maxUsd))return false;if(type&&o.type!==type)return false;if(beds&&(Number(beds)>=3?o.beds<3:o.beds!==Number(beds)))return false;if(furn&&o.furn!==1)return false;if(role&&o.role!==role)return false;if(saved&&!(me.saved||[]).includes(r.id))return false;return true;});
   const out=await decorate(me,rows,requests,feedback,env),sort=q.get("sort")||"match";out.sort(sort==="budget"?(a,b)=>usdValue(a,"min")-usdValue(b,"min"):sort==="new"?(a,b)=>b.id-a.id:(a,b)=>(b.match.rank??b.match.s)-(a.match.rank??a.match.s));return json(out);
  }
  if(path==="/api/people/me"&&method==="PUT"){
   const p=JSON.parse(authRow.data_json),b=body;if(b.termsAccepted!==true)return json({error:"You must accept the current Terms and public profile disclosure before saving."},400);const priorTermsVersion=p.termsVersion;p.termsVersion=TERMS_VERSION;p.termsAcceptedAt=priorTermsVersion===TERMS_VERSION&&p.termsAcceptedAt?p.termsAcceptedAt:new Date().toISOString();p.publicListing=b.publicListing===true;if(typeof b.bio==="string"&&b.bio.trim()){const m=await moderateWithFallback(env,b.bio);if(m.action!=="allow")return json({error:m.label==="contact"?"Please remove phone numbers, e-mails and social handles from your description. Chat inside RoomieMatch first.":"Your description contains content that is not allowed."},400);}
   if(typeof b.photo==="string"){if(b.photo==="")p.photo="";else{const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(b.photo);if(!m)return json({error:"Unsupported image. Use JPG, PNG or WebP."},400);let bin;try{bin=Uint8Array.from(atob(m[2]),c=>c.charCodeAt(0));}catch{return json({error:"Invalid image data."},400);}if(bin.length>307200)return json({error:"Image is too large (max 300 KB)."},400);const valid=m[1]==="jpeg"?bin[0]===255&&bin[1]===216:m[1]==="png"?bin[0]===137&&bin[1]===80&&bin[2]===78&&bin[3]===71:String.fromCharCode(...bin.slice(0,4))==="RIFF"&&String.fromCharCode(...bin.slice(8,12))==="WEBP";if(!valid)return json({error:"That file is not a valid image."},400);p.photo=b.photo;}}
   for(const k of ["name","city","bio"])if(typeof b[k]==="string")p[k]=b[k].trim().slice(0,k==="bio"?500:60);if(typeof b.phone==="string"){const phone=b.phone.trim();if(!validPhone(phone))return json({error:"Enter a valid international phone number, including + and country code (for example +923001234567)."},400);if(p.phoneVerified===true&&phone!==p.phone)return json({error:"Changing a verified phone number requires the secure phone-change verification flow."},409);const duplicate=await db.prepare("SELECT id FROM users WHERE json_extract(data_json,'$.phone')=? AND id<>? LIMIT 1").bind(phone,authRow.id).first();if(duplicate)return json({error:"That phone number is already associated with another RoomieMatch account."},409);if(phone!==p.phone){p.phone=phone;p.phoneVerified=false;}}for(const k of ["min","max"])if(Number.isFinite(Number(b[k]))&&b[k]!=="")p[k]=Math.max(0,Number(b[k]));if(typeof b.country==="string")p.country=b.country.slice(0,60);p.currency=currencyForCountry(p.country||"Pakistan");for(const k of ["min","max"])p[k+"_usd"]=await toUSD(p[k],p.currency);if(b.gender!=null){const gender=b.gender==="woman"?"female":b.gender==="man"?"male":b.gender;if(!["male","female"].includes(gender))return json({error:"Gender must be Male or Female."},400);p.gender=gender;}if(["any","male","female"].includes(b.gender_preference))p.gender_preference=b.gender_preference;else if(b.gender_preference==="")p.gender_preference="any";if(b.gender_preference_custom!=null)p.gender_preference_custom=!!b.gender_preference_custom;if(b.age!=null)p.age=clamp(b.age,18,99,22);if(b.beds!=null)p.beds=clamp(b.beds,1,10,1);for(const k of ["sleep","clean","guests","noise"]){if(b[k]!=null)p[k]=clamp(b[k],1,5,3);if(b.w?.[k]!=null)p.w[k]=clamp(b.w[k],1,5,3);}for(const k of ["smoke","pets","nosmoke","nopets","furn","wfh","veg"])if(b[k]!=null)p[k]=b[k]?1:0;if(["host","seeker"].includes(b.role))p.role=b.role;if(["room","flat","house","studio"].includes(b.type))p.type=b.type;if(typeof b.movein==="string"&&(b.movein===""||/^\d{4}-\d{2}-\d{2}$/.test(b.movein)))p.movein=b.movein;if(["3","6","12"].includes(String(b.stay)))p.stay=String(b.stay);if(typeof b.profession==="string")p.profession=b.profession.trim().slice(0,40);for(const k of ["area","anchor"])if(typeof b[k]==="string"&&places.valid(b[k]))p[k]=b[k];p.done=1;await saveProfile(db,authRow,p);return json({...p,email:authRow.email});
  }
  if(path==="/api/people/me/export"&&method==="GET"){
   const profile=JSON.parse(authRow.data_json||"{}");
   for(const key of ["passHash","pass_hash","fails","lockUntil","lock_until","verifyHash","verifyExp","resetHash","resetExp","resetOtpHash","resetOtpExpiresAt","resetOtpAttempts","resetOtpSentAt","resetTokenHash","resetTokenExpiresAt"])delete profile[key];
   const [requests,messages,feedback,reports]=await Promise.all([
    db.prepare("SELECT id,from_user,to_user,status,created_at,data_json FROM requests WHERE from_user=? OR to_user=? ORDER BY created_at DESC").bind(authRow.id,authRow.id).all(),
    db.prepare("SELECT id,from_user,to_user,message_text,created_at,data_json FROM messages WHERE from_user=? OR to_user=? ORDER BY created_at DESC LIMIT 2000").bind(authRow.id,authRow.id).all(),
    db.prepare("SELECT by_user,target_user,value,created_at,data_json FROM feedback WHERE by_user=? OR target_user=? ORDER BY created_at DESC").bind(authRow.id,authRow.id).all(),
    db.prepare("SELECT id,data_json FROM reports WHERE CAST(json_extract(data_json,'$.by') AS INTEGER)=? ORDER BY id DESC").bind(authRow.id).all()
   ]);
   return json({exportedAt:new Date().toISOString(),account:{id:Number(authRow.id),email:authRow.email},profile,requests:requests.results||[],messages:messages.results||[],feedback:feedback.results||[],reports:reports.results||[]});
  }
  if(path==="/api/people/me"&&method==="DELETE"){
   const id=Number(authRow.id),minimal={name:"Deleted account",deleted:true,deletedAt:Date.now(),publicListing:false};
   await db.batch([
    db.prepare("DELETE FROM messages WHERE from_user=? OR to_user=?").bind(id,id),
    db.prepare("DELETE FROM requests WHERE from_user=? OR to_user=?").bind(id,id),
    db.prepare("DELETE FROM feedback WHERE by_user=? OR target_user=?").bind(id,id),
    db.prepare("UPDATE users SET email=?,pass_hash='',token_version=COALESCE(token_version,0)+1,data_json=? WHERE id=?").bind("deleted+"+id+"@deleted.invalid",JSON.stringify(minimal),id)
   ]);
   return json({ok:true});
  }
  if(path==="/api/people/tags"&&method==="POST")return json((await tagsWithFallback(env,[body]))[0]||[]);
  if(path==="/api/people/extract"&&method==="POST")return json(await extractWithFallback(env,String(body.bio||"").slice(0,1000)));
  if(path==="/api/people/price"&&method==="POST"){const p=await rentWithFallback(env,{...body,area:places.valid(body.area||"")?body.area:""}),currency=currencyForCountry(body.country||"Pakistan"),low=await fromUSD(p.low,currency),mid=await fromUSD(p.mid,currency),high=await fromUSD(p.high,currency),ask=((+body.min||0)+(+body.max||0))/2;return json({...p,low,mid,high,currency,verdict:!ask?"":ask<low*.9?"below":ask>high*1.1?"above":"fair"});}
  const m=path.match(/^\/api\/people\/(\d+)(?:\/(similar|feedback|save|block|report))?$/);if(!m)return json({error:"Not found"},404);const id=Number(m[1]),action=m[2],targetRow=await db.prepare("SELECT id,email,data_json FROM users WHERE id=?").bind(id).first();if(!targetRow||id===me.id||isAdminAccount(env,targetRow.email))return nf();const target=publicUser(targetRow),targetPrivate=JSON.parse(targetRow.data_json);if(hidden(me,{...target,id})||(targetPrivate.blocked||[]).includes(me.id)||!genderCompatible(me,target))return nf();
  if(action==="similar"&&method==="GET"){const {users,requests,feedback}=await getRows(db),pool=users.filter(r=>r.id!==id&&r.id!==me.id&&!isAdminAccount(env,r.email)&&!hidden(me,{...publicUser(r),id:r.id})&&!(JSON.parse(r.data_json).blocked||[]).includes(me.id)&&genderCompatible(target,publicUser(r))).map(publicUser);const found=pool.map(o=>({o,m:match(target,o)})).sort((a,b)=>{const da=["sleep","clean","guests","noise"].reduce((s,k)=>s+Math.abs((target[k]||0)-(a.o[k]||0)),0),dbb=["sleep","clean","guests","noise"].reduce((s,k)=>s+Math.abs((target[k]||0)-(b.o[k]||0)),0);return da-dbb;}).slice(0,4);const rows=found.map(x=>users.find(r=>r.id===x.o.id)),out=await decorate(me,rows,requests,feedback,env);return json(out.map(x=>({...x,why:["similar lifestyle"]})));}
  if(action==="feedback"&&method==="POST"){if(!["like","skip",""].includes(body.value))return json({error:"Feedback must be like or skip."},400);const prior=await db.prepare("SELECT id FROM feedback WHERE by_user=? AND target_user=? ORDER BY created_at DESC LIMIT 1").bind(me.id,id).first();if(body.value===""){if(prior)await db.prepare("DELETE FROM feedback WHERE id=?").bind(prior.id).run();return json({ok:true,value:"",message:"Preference cleared."});}const now=Date.now(),data=JSON.stringify({by:me.id,target:id,value:body.value,at:now});if(prior)await db.prepare("UPDATE feedback SET value=?,created_at=?,data_json=? WHERE id=?").bind(body.value,now,data,prior.id).run();else{const fid=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM feedback").first()).id);await db.prepare("INSERT INTO feedback(id,by_user,target_user,value,created_at,data_json) VALUES(?,?,?,?,?,?)").bind(fid,me.id,id,body.value,now,data).run();}return json({ok:true,value:body.value,message:"Preference saved for future model development. This Cloudflare rules engine does not train models automatically."});}
  if(action==="save"&&method==="POST"){const p=JSON.parse(authRow.data_json),arr=p.saved||[],on=!arr.includes(id);p.saved=on?[...arr,id]:arr.filter(x=>x!==id);await saveProfile(db,authRow,p);return json({saved:on});}
  if(action==="block"&&method==="POST"){const p=JSON.parse(authRow.data_json);p.blocked=[...new Set([...(p.blocked||[]),id])];p.saved=(p.saved||[]).filter(x=>x!==id);await saveProfile(db,authRow,p);return json({ok:true});}
  if(action==="report"&&method==="POST"){const reason=String(body.reason||"").trim().slice(0,300);if(!reason)return json({error:"Please describe the problem."},400);const rid=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM reports").first()).id),now=Date.now();await db.prepare("CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id INTEGER, detail TEXT, created_at INTEGER NOT NULL)").run();await db.batch([db.prepare("INSERT INTO reports(id,data_json) VALUES(?,?)").bind(rid,JSON.stringify({id:rid,by:me.id,target:id,reason,at:now})),db.prepare("INSERT INTO admin_audit(actor_email,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?)").bind("member:"+me.id,"report_submitted","report",rid,reason,now)]);return json({ok:true},201);}
  if(!action&&method==="GET"){const rows=await getRows(db),out=(await decorate(me,[targetRow],rows.requests,rows.feedback,env))[0],p=await rentWithFallback(env,target),currency=currencyForCountry(target.country||"Pakistan"),low=await fromUSD(p.low,currency),mid=await fromUSD(p.mid,currency),high=await fromUSD(p.high,currency),ask=((+target.min||0)+(+target.max||0))/2;out.price={...p,low,mid,high,currency,verdict:!ask?"":ask<low*.9?"below":ask>high*1.1?"above":"fair"};return json(out);}
  return json({error:"Method not allowed"},405);
 }catch(e){return json({error:"Unable to process this request."},500);}
}

export async function handlePublicPeople(request,env,path){
 const db=env.roomiematch_db,url=new URL(request.url),q=url.searchParams;
 if(/^\/api\/public\/people\/\d+$/.test(path))return json({error:"Sign in to view full roommate profiles."},401);
 const admins=adminEmailSet(env);
 const result=await db.prepare("SELECT id,email,data_json FROM users ORDER BY id DESC LIMIT 500").all();
 const candidates=(result.results||[]).filter(row=>!admins.has(String(row.email||"").toLowerCase())).map(row=>({row,profile:publicProfile(row),private:JSON.parse(row.data_json||"{}")})).filter(x=>x.profile.done&&x.private.termsVersion===TERMS_VERSION&&x.private.publicListing===true&&x.private.suspended!==true&&x.private.deleted!==true);
 let list=candidates.filter(({profile})=>{
  if(q.get("city")&&!String(profile.city||"").toLowerCase().includes(q.get("city").toLowerCase()))return false;
  if(q.get("role")&&profile.role!==q.get("role"))return false;
  return true;
 }).map(({row,profile})=>({
  id:Number(row.id),
  role:profile.role==="host"?"host":"seeker",
  city:String(profile.city||"").slice(0,60),
  min:Number(profile.min||0),
  max:Number(profile.max||0),
  currency:String(profile.currency||"PKR").slice(0,4),
  publicView:true
 }));
 const sort=q.get("sort")||"new";
 if(sort==="budget"&&new Set(list.map(x=>x.currency)).size===1)list.sort((a,b)=>a.min-b.min);
 else list.sort((a,b)=>b.id-a.id);
 return json(list.slice(0,100));
}