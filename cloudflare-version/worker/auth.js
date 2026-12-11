import bcrypt from "bcryptjs";
import {currencyForCountry} from "./currency.js";
const enc = new TextEncoder();
const json = (data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
const hex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256",enc.encode(value)));
const randomSecret = () => hex(crypto.getRandomValues(new Uint8Array(24)));
async function deliverLink(env,request,email,subject,kind,token){const url=new URL("/",request.url);url.hash=kind+"/"+token;const link=url.toString();if(env.RESEND_API_KEY&&env.MAIL_FROM){try{const r=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from:env.MAIL_FROM,to:[email],subject,html:`<p>${subject}</p><p><a href=\"${link}\">Continue to RoomieMatch</a></p><p>This link expires soon. If you did not request it, ignore this email.</p>`})});if(r.ok)return {sent:true};}catch{}}return {sent:false,devLink:link};}
async function hmac(secret,data){const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return b64(await crypto.subtle.sign("HMAC",k,enc.encode(data)));}
export async function signToken(payload,secret,ttl=604800){const head=b64(enc.encode(JSON.stringify({alg:"HS256",typ:"JWT"}))),body=b64(enc.encode(JSON.stringify({...payload,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+ttl}))),s=head+"."+body;return s+"."+await hmac(secret,s);}
export async function verifyToken(token,secret){try{const [h,p,s]=token.split(".");if(!h||!p||!s||token.split(".").length!==3)return null;const header=JSON.parse(new TextDecoder().decode(unb64(h)));if(header.alg!=="HS256"||await hmac(secret,h+"."+p)!==s)return null;const v=JSON.parse(new TextDecoder().decode(unb64(p)));if(!v.exp||v.exp<Math.floor(Date.now()/1000))return null;return v;}catch{return null;}}
export async function hashPassword(pw){const salt=crypto.getRandomValues(new Uint8Array(16));const key=await crypto.subtle.importKey("raw",enc.encode(pw),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:100000,hash:"SHA-256"},key,256);return `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;}
export async function verifyPassword(pw,stored){if(String(stored).startsWith("pbkdf2$")){try{const [,it,salt,hash]=stored.split("$");const key=await crypto.subtle.importKey("raw",enc.encode(pw),"PBKDF2",false,["deriveBits"]);const bits=new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(salt),iterations:Number(it),hash:"SHA-256"},key,256)),expected=unb64(hash);if(bits.length!==expected.length)return false;let diff=0;for(let i=0;i<bits.length;i++)diff|=bits[i]^expected[i];return diff===0;}catch{return false;}}if(/^\$2[aby]\$/.test(stored||"")){try{return await bcrypt.compare(pw,stored);}catch{return false;}}return false;}
export function publicUser(row){const p=JSON.parse(row.data_json||"{}"),email=String(row.email||"").toLowerCase(),demo=email.endsWith("@demo.test");if(demo){const demoGenders={"ayesha@demo.test":"female","hamza@demo.test":"male","sara@demo.test":"female","daniel@demo.test":"male","noor@demo.test":"female","bilal@demo.test":"male","emma@demo.test":"female","zain@demo.test":"male"};if(!p.gender&&demoGenders[email])p.gender=demoGenders[email];}if(p.gender==="woman")p.gender="female";else if(p.gender==="man")p.gender="male";if(!["male","female","nonbinary"].includes(p.gender))p.gender="";if(!["any","male","female"].includes(p.gender_preference))p.gender_preference="";if(!p.currency){const city=String(p.city||"").trim().toLowerCase(),demoCountries={"faisalabad":"Pakistan","lahore":"Pakistan","karachi":"Pakistan","islamabad":"Pakistan","rawalpindi":"Pakistan","london":"United Kingdom","toronto":"Canada"};p.country=p.country||(demo?demoCountries[city]:"")||"United States";p.currency=currencyForCountry(p.country);}if(p.gender==="female")p.gender="woman";else if(p.gender==="male")p.gender="man";const countryCodes={"Pakistan":"PK","United Kingdom":"GB","Canada":"CA","United States":"US","India":"IN","United Arab Emirates":"AE","Australia":"AU","New Zealand":"NZ","Germany":"DE","France":"FR","Saudi Arabia":"SA","Bangladesh":"BD","Nigeria":"NG","South Africa":"ZA","Turkey":"TR","Türkiye":"TR","Singapore":"SG"};p.country=countryCodes[p.country]||p.country;p.currency=currencyForCountry(p.country);const {passHash,pass_hash,fails,lockUntil,lock_until,verifyHash,verifyExp,resetHash,resetExp,tv,email:privateEmail,saved,blocked,taste,swipes,...safe}=p;return {...safe,id:row.id,email:row.email,saved:saved||[],blocked:blocked||[]};}
export function publicProfile(row){const p=publicUser(row);delete p.email;delete p.saved;delete p.blocked;return p;}
export async function authenticate(request,env){const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");const p=await verifyToken(token,env.JWT_SECRET);if(!p?.uid)return null;const row=await env.roomiematch_db.prepare("SELECT id,email,token_version,data_json FROM users WHERE id=?").bind(p.uid).first();if(!row||Number(row.token_version||0)!==Number(p.tv||0))return null;return row;}
const pwOk=p=>p.length>=8&&/[a-z]/i.test(p)&&/\d/.test(p);
let limitsReady=false;
async function rateLimit(db,request,key,max,windowMs){if(!limitsReady){await db.prepare("CREATE TABLE IF NOT EXISTS auth_limits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)").run();limitsReady=true;}const ip=request.headers.get("cf-connecting-ip")||"unknown",raw=`${ip}:${key}`,digest=await crypto.subtle.digest("SHA-256",enc.encode(raw)),bucket=hex(digest),now=Date.now(),row=await db.prepare("SELECT count,reset_at FROM auth_limits WHERE bucket=?").bind(bucket).first();if(!row||Number(row.reset_at)<=now){await db.prepare("INSERT INTO auth_limits(bucket,count,reset_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=1,reset_at=excluded.reset_at").bind(bucket,now+windowMs).run();return true;}if(Number(row.count)>=max)return false;await db.prepare("UPDATE auth_limits SET count=count+1 WHERE bucket=?").bind(bucket).run();return true;}
export async function handleAuth(request,env,path){const db=env.roomiematch_db,method=request.method;let body={};if(method==="POST"){try{body=await request.json();}catch{return json({error:"Invalid request body."},400);}}
 if(path==="/api/auth/login"&&method==="POST"){
  const email=String(body.email||"").trim().toLowerCase(),pw=String(body.password||"");if(!await rateLimit(db,request,`login:${email}`,15,900000))return json({error:"Too many attempts. Try again in a few minutes."},429);const u=await db.prepare("SELECT * FROM users WHERE email=?").bind(email).first();if(!u)return json({error:"Invalid email or password."},401);if(Number(u.lock_until||0)>Date.now())return json({error:"Too many failed attempts. Try again in a few minutes."},423);
  if(!await verifyPassword(pw,u.pass_hash)){const fails=Number(u.fails||0)+1,locked=fails>=5;await db.prepare("UPDATE users SET fails=?,lock_until=? WHERE id=?").bind(locked?0:fails,locked?Date.now()+600000:0,u.id).run();return json({error:"Invalid email or password."},401);}
  await db.prepare("UPDATE users SET fails=0,lock_until=0 WHERE id=?").bind(u.id).run();const token=await signToken({uid:u.id,tv:Number(u.token_version||0)},env.JWT_SECRET);return json({token,user:publicUser(u)});
 }
 if(path==="/api/auth/me"&&method==="GET"){const u=await authenticate(request,env);return u?json(publicUser(u)):json({error:"Please log in again."},401);}
 if(path==="/api/auth/signup"&&method==="POST"){
  const name=String(body.name||"").trim(),email=String(body.email||"").trim().toLowerCase(),pw=String(body.password||""),gender=String(body.gender||"");
  if(!await rateLimit(db,request,"signup",10,3600000))return json({error:"Too many sign-ups from this network. Try again later."},429);
  if(name.length<2)return json({error:"Enter your name."},400);
  if(!["woman","man","nonbinary"].includes(gender))return json({error:"Choose your gender to see compatible roommate suggestions."},400);
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json({error:"Enter a valid email address."},400);
  if(!pwOk(pw))return json({error:"Password needs 8+ characters with a letter and a number."},400);
  if(await db.prepare("SELECT id FROM users WHERE email=?").bind(email).first())return json({error:"That email is already registered. Log in instead."},409);
  const verifyTokenValue=randomSecret(),verifyHash=await sha256(verifyTokenValue),profile={name,age:22,city:"",country:"PK",currency:"PKR",gender:gender==="woman"?"female":gender==="man"?"male":"nonbinary",gender_preference:"any",area:"",anchor:"",min:30000,max:80000,min_usd:107,max_usd:286,sleep:3,clean:3,guests:3,noise:3,smoke:0,pets:0,nosmoke:0,nopets:0,role:"seeker",type:"room",beds:1,furn:0,bio:"",profession:"",photo:"",w:{sleep:3,clean:3,guests:2,noise:2},saved:[],blocked:[],movein:"",stay:"6",done:0,verified:0,verifyHash,verifyExp:Date.now()+86400000};
  const pass=await hashPassword(pw),id=Math.max(100,Number((await db.prepare("SELECT COALESCE(MAX(id),99)+1 AS id FROM users").first()).id));
  await db.prepare("INSERT INTO users(id,email,pass_hash,fails,lock_until,token_version,data_json) VALUES(?,?,?,0,0,0,?)").bind(id,email,pass,JSON.stringify(profile)).run();
  const demoRows=await db.prepare("SELECT id,email,data_json FROM users WHERE id<100 AND id<>1").all();for(const demo of demoRows.results||[]){const dp=publicUser(demo);if(dp.gender!==gender)continue;const rid=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM requests").first()).id),at=Date.now(),rq={id:rid,from:demo.id,to:id,status:"pending",at};await db.prepare("INSERT INTO requests(id,from_user,to_user,status,created_at,data_json) VALUES(?,?,?,?,?,?)").bind(rid,demo.id,id,"pending",at,JSON.stringify(rq)).run();if((await db.prepare("SELECT COUNT(*) AS n FROM requests WHERE to_user=? AND status='pending'").bind(id).first()).n>=2)break;}
  const mail=await deliverLink(env,request,email,"Verify your RoomieMatch email","verify",verifyTokenValue),row={id,email,data_json:JSON.stringify(profile),token_version:0},token=await signToken({uid:id,tv:0},env.JWT_SECRET);
  return json({token,user:publicUser(row),...mail},201);
 }
 if(path==="/api/auth/verify"&&method==="POST"){
  const hash=await sha256(String(body.token||"")),rows=await db.prepare("SELECT id,email,data_json,token_version FROM users").all();
  for(const row of rows.results||[]){const p=JSON.parse(row.data_json||"{}");if(p.verifyHash===hash&&Number(p.verifyExp||0)>Date.now()){p.verified=1;delete p.verifyHash;delete p.verifyExp;await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(p),row.id).run();return json({ok:true});}}
  return json({error:"This verification link is invalid or has expired."},400);
 }
 if(path==="/api/auth/resend"&&method==="POST"){
  const u=await authenticate(request,env);if(!u)return json({error:"Please log in again."},401);const p=JSON.parse(u.data_json||"{}");
  if(p.verified)return json({ok:true,already:true});if(!await rateLimit(db,request,`resend:${u.id}`,3,3600000))return json({error:"Please wait a while before requesting another email."},429);
  const t=randomSecret();p.verifyHash=await sha256(t);p.verifyExp=Date.now()+86400000;await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(p),u.id).run();
  return json({ok:true,...await deliverLink(env,request,u.email,"Verify your RoomieMatch email","verify",t)});
 }
 if(path==="/api/auth/forgot"&&method==="POST"){
  const email=String(body.email||"").trim().toLowerCase();if(!await rateLimit(db,request,`forgot:${email}`,5,3600000))return json({error:"Too many requests. Try again later."},429);
  const u=await db.prepare("SELECT id,email,data_json FROM users WHERE email=?").bind(email).first();if(!u||Number(u.id)<100)return json({ok:true});
  const p=JSON.parse(u.data_json||"{}"),t=randomSecret();p.resetHash=await sha256(t);p.resetExp=Date.now()+3600000;await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(p),u.id).run();
  return json({ok:true,...await deliverLink(env,request,email,"Reset your RoomieMatch password","reset",t)});
 }
 if(path==="/api/auth/reset"&&method==="POST"){
  const pw=String(body.password||""),hash=await sha256(String(body.token||""));if(!pwOk(pw))return json({error:"Password needs 8+ characters with a letter and a number."},400);
  const rows=await db.prepare("SELECT id,data_json,token_version FROM users").all();
  for(const row of rows.results||[]){const p=JSON.parse(row.data_json||"{}");if(p.resetHash===hash&&Number(p.resetExp||0)>Date.now()){const pass=await hashPassword(pw);p.verified=1;delete p.resetHash;delete p.resetExp;delete p.verifyHash;delete p.verifyExp;await db.prepare("UPDATE users SET pass_hash=?,token_version=token_version+1,fails=0,lock_until=0,data_json=? WHERE id=?").bind(pass,JSON.stringify(p),row.id).run();return json({ok:true});}}
  return json({error:"This reset link is invalid or has expired."},400);
 }
 return json({error:"Not found"},404);
}
export const jsonResponse=json;
