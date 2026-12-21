import bcrypt from "bcryptjs";
import {currencyForCountry} from "./currency.js";
const enc = new TextEncoder();
const json = (data,status=200,extra={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...extra}});
const sessionJson=(data,token)=>json(data,200,{"Set-Cookie":`__Host-rm_session=${token}; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax`});
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
const hex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const sha256 = async value => hex(await crypto.subtle.digest("SHA-256",enc.encode(value)));
const randomSecret = () => hex(crypto.getRandomValues(new Uint8Array(24)));
async function hmac(secret,data){const k=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return b64(await crypto.subtle.sign("HMAC",k,enc.encode(data)));}
export async function signToken(payload,secret,ttl=604800){const head=b64(enc.encode(JSON.stringify({alg:"HS256",typ:"JWT"}))),body=b64(enc.encode(JSON.stringify({...payload,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+ttl}))),s=head+"."+body;return s+"."+await hmac(secret,s);}
export async function verifyToken(token,secret){try{const [h,p,s]=token.split(".");if(!h||!p||!s||token.split(".").length!==3)return null;const header=JSON.parse(new TextDecoder().decode(unb64(h)));if(header.alg!=="HS256"||await hmac(secret,h+"."+p)!==s)return null;const v=JSON.parse(new TextDecoder().decode(unb64(p)));if(!v.exp||v.exp<Math.floor(Date.now()/1000))return null;return v;}catch{return null;}}
export async function hashPassword(pw){const salt=crypto.getRandomValues(new Uint8Array(16));const key=await crypto.subtle.importKey("raw",enc.encode(pw),"PBKDF2",false,["deriveBits"]);const iterations=600000;const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations,hash:"SHA-256"},key,256);return "pbkdf2$"+iterations+"$"+b64(salt)+"$"+b64(bits);}
export async function verifyPassword(pw,stored){if(String(stored).startsWith("pbkdf2$")){try{const [,it,salt,hash]=stored.split("$"),iterations=Number(it);if(!Number.isInteger(iterations)||iterations<100000||iterations>1000000)return false;const key=await crypto.subtle.importKey("raw",enc.encode(pw),"PBKDF2",false,["deriveBits"]);const bits=new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(salt),iterations,hash:"SHA-256"},key,256)),expected=unb64(hash);if(bits.length!==expected.length)return false;let diff=0;for(let i=0;i<bits.length;i++)diff|=bits[i]^expected[i];return diff===0;}catch{return false;}}if(/^\$2[aby]\$/.test(stored||"")){try{return await bcrypt.compare(pw,stored);}catch{return false;}}return false;}
export function publicUser(row){const p=JSON.parse(row.data_json||"{}");if(p.gender==="woman")p.gender="female";else if(p.gender==="man")p.gender="male";if(!["male","female"].includes(p.gender))p.gender="";if(!["any","male","female"].includes(p.gender_preference))p.gender_preference="";p.country=p.country||"United States";if(!p.currency)p.currency=currencyForCountry(p.country);const countryCodes={"Pakistan":"PK","United Kingdom":"GB","Canada":"CA","United States":"US","India":"IN","United Arab Emirates":"AE","Australia":"AU","New Zealand":"NZ","Germany":"DE","France":"FR","Saudi Arabia":"SA","Bangladesh":"BD","Nigeria":"NG","South Africa":"ZA","Turkey":"TR","Türkiye":"TR","Singapore":"SG"};p.country=countryCodes[p.country]||p.country;p.currency=currencyForCountry(p.country);const {passHash,pass_hash,fails,lockUntil,lock_until,verifyHash,verifyExp,resetHash,resetExp,resetOtpHash,resetOtpExpiresAt,resetOtpAttempts,resetOtpSentAt,resetTokenHash,resetTokenExpiresAt,tv,googleSub,phone,phoneVerified,email:privateEmail,saved,blocked,taste,swipes,...safe}=p;return {...safe,id:row.id,email:row.email,saved:saved||[],blocked:blocked||[]};}
const adminEmails=env=>String(env?.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean);
const roleUser=(row,env)=>({...publicUser(row),phone:JSON.parse(row.data_json||"{}").phone||"",phoneVerified:false,isAdmin:adminEmails(env).includes(String(row.email||"").toLowerCase())});
export function publicProfile(row){const p=publicUser(row);delete p.email;delete p.saved;delete p.blocked;delete p.interests;return p;}
export async function authenticate(request,env){const cookie=request.headers.get("cookie")||"",token=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith("__Host-rm_session="))?.slice("__Host-rm_session=".length)||"";const p=await verifyToken(token,env.JWT_SECRET);if(!p?.uid)return null;const row=await env.roomiematch_db.prepare("SELECT id,email,token_version,data_json FROM users WHERE id=?").bind(p.uid).first();if(!row||Number(row.token_version||0)!==Number(p.tv||0))return null;return row;}
const pwOk=p=>typeof p==="string"&&p.length>=15&&p.length<=128&&new TextEncoder().encode(p).length<=1024;
let limitsReady=false;
async function rateLimit(db,request,key,max,windowMs,global=false){if(!limitsReady){await db.prepare("CREATE TABLE IF NOT EXISTS auth_limits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)").run();limitsReady=true;}const ip=request.headers.get("cf-connecting-ip")||"unknown",raw=global?key:`${ip}:${key}`,digest=await crypto.subtle.digest("SHA-256",enc.encode(raw)),bucket=hex(digest),now=Date.now(),row=await db.prepare("SELECT count,reset_at FROM auth_limits WHERE bucket=?").bind(bucket).first();if(!row||Number(row.reset_at)<=now){await db.prepare("INSERT INTO auth_limits(bucket,count,reset_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=1,reset_at=excluded.reset_at").bind(bucket,now+windowMs).run();return true;}if(Number(row.count)>=max)return false;await db.prepare("UPDATE auth_limits SET count=count+1 WHERE bucket=?").bind(bucket).run();return true;}
function validPhone(value){const phone=String(value||"").trim();if(!/^\+[1-9]\d{7,14}$/.test(phone))return false;const digits=phone.slice(1);if(/^([0-9])\1+$/.test(digits))return false;if(/^(?:0123456789|1234567890|9876543210)$/.test(digits.slice(-10)))return false;return true;}
async function verifyTurnstile(env,request,token){if(!env.TURNSTILE_SECRET_KEY)return {ok:false,status:503,error:"Turnstile is not configured yet."};if(!token)return {ok:false,status:400,error:"Complete the security check first."};try{const form=new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:String(token)}),ip=request.headers.get("cf-connecting-ip");if(ip)form.set("remoteip",ip);const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});const result=await response.json();if(!result.success)return {ok:false,status:400,error:"Security check failed. Please try again."};if(env.TURNSTILE_HOSTNAME&&result.hostname!==env.TURNSTILE_HOSTNAME)return {ok:false,status:400,error:"Security check hostname mismatch."};return {ok:true};}catch{return {ok:false,status:503,error:"Could not validate the security check. Try again."};}}
async function verifyGoogleCredential(env,credential){if(!env.GOOGLE_CLIENT_ID)return {error:"Google sign-in is not configured yet.",status:503};if(!credential||String(credential).length>10000)return {error:"Google sign-in failed. Please try again.",status:400};try{const response=await fetch("https://oauth2.googleapis.com/tokeninfo?id_token="+encodeURIComponent(credential));if(!response.ok)return {error:"Google credential is invalid or expired.",status:401};const data=await response.json(),audience=String(data.aud||"");if(!["accounts.google.com","https://accounts.google.com"].includes(String(data.iss||""))||audience!==String(env.GOOGLE_CLIENT_ID)||Number(data.exp||0)<=Math.floor(Date.now()/1000)||data.email_verified!=="true"||!data.sub||!data.email)return {error:"Google could not verify this account.",status:401};return {sub:String(data.sub),email:String(data.email).trim().toLowerCase(),name:String(data.name||data.given_name||"").trim().slice(0,80)};}catch{return {error:"Google sign-in could not be verified. Try again.",status:503};}}
function initialProfile(name,gender,phone,googleSub){return {name,age:22,city:"",country:"PK",currency:"PKR",gender,gender_preference:"any",area:"",anchor:"",min:30000,max:80000,min_usd:107,max_usd:286,sleep:3,clean:3,guests:3,noise:3,smoke:0,pets:0,nosmoke:0,nopets:0,role:"seeker",type:"room",beds:1,furn:0,bio:"",profession:"",photo:"",w:{sleep:3,clean:3,guests:2,noise:2},saved:[],blocked:[],movein:"",stay:"6",done:0,verified:1,phone,phoneVerified:false,googleSub,createdAt:new Date().toISOString()};}

const constantTimeTextEqual=(a,b)=>{a=String(a||"");b=String(b||"");let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;};
async function sendTransactionalEmail(env,to,subject,textBody,htmlBody,idempotencyKey){
 if(!env.RESEND_API_KEY||!env.MAIL_FROM)return false;
 try{const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":idempotencyKey},body:JSON.stringify({from:env.MAIL_FROM,to:[to],subject,text:textBody,html:htmlBody})});return response.ok;}catch{return false;}
}
function resetCode(){return String(crypto.getRandomValues(new Uint32Array(1))[0]%100000000).padStart(8,"0");}
function clearResetFields(profile){for(const key of ["resetOtpHash","resetOtpExpiresAt","resetOtpAttempts","resetOtpSentAt","resetTokenHash","resetTokenExpiresAt"])delete profile[key];}
function clearOtpFields(profile){for(const key of ["resetOtpHash","resetOtpExpiresAt","resetOtpAttempts","resetOtpSentAt"])delete profile[key];}
async function requestPasswordReset(db,request,env,body){
 const email=String(body.email||"").trim().toLowerCase(),generic={success:true,message:"If an account exists for that email, a verification code will be sent."};
 const challenge=await verifyTurnstile(env,request,body.turnstileToken);if(!challenge.ok)return json({error:challenge.error},challenge.status);
 if(!email||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return json(generic);
 if(!env.RESEND_API_KEY||!env.MAIL_FROM)return json({error:"Email recovery is temporarily unavailable. Please try again later."},503);
 const emailHash=await sha256(email);
 if(!await rateLimit(db,request,"password-reset-request:"+emailHash,3,3600000)||!await rateLimit(db,request,"password-reset-account:"+emailHash,3,3600000,true))return json(generic);
 const user=await db.prepare("SELECT id,email,data_json FROM users WHERE lower(email)=? LIMIT 1").bind(email).first();if(!user)return json(generic);
 const profile=JSON.parse(user.data_json||"{}"),code=resetCode(),now=Date.now();
 profile.resetOtpHash=await hmac(env.JWT_SECRET,"roomiematch-password-reset:"+user.id+":"+email+":"+code);
 profile.resetOtpExpiresAt=now+600000;profile.resetOtpAttempts=0;profile.resetOtpSentAt=now;delete profile.resetTokenHash;delete profile.resetTokenExpiresAt;
 await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),user.id).run();
 const sent=await sendTransactionalEmail(env,email,"Your RoomieMatch password reset code",`Your RoomieMatch verification code is ${code}. It expires in 10 minutes. If you did not request a password reset, ignore this email.`,`<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#33252a"><h2>Reset your RoomieMatch password</h2><p>Enter this verification code in RoomieMatch:</p><p style="font-size:30px;font-weight:700;letter-spacing:8px">${code}</p><p>This code expires in 10 minutes and can only be used once.</p><p>If you did not request this, ignore this email.</p></div>`,"password-reset/"+user.id+"/"+randomSecret());
 if(!sent){clearResetFields(profile);await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),user.id).run();return json({error:"Email recovery is temporarily unavailable. Please try again later."},503);}
 return json(generic);
}
async function verifyPasswordResetCode(db,request,env,body){
 const email=String(body.email||"").trim().toLowerCase(),code=String(body.code||"").replace(/\s/g,""),generic={error:"The verification code is invalid or expired."};
 if(!email||email.length>254||!/^[0-9]{8}$/.test(code))return json(generic,400);
 const emailHash=await sha256(email);
 if(!await rateLimit(db,request,"password-reset-verify:"+emailHash,8,900000)||!await rateLimit(db,request,"password-reset-verify-account:"+emailHash,12,900000,true))return json(generic,429);
 const user=await db.prepare("SELECT id,email,token_version,data_json FROM users WHERE lower(email)=? LIMIT 1").bind(email).first();if(!user)return json(generic,400);
 const profile=JSON.parse(user.data_json||"{}"),now=Date.now();
 if(!profile.resetOtpHash||Number(profile.resetOtpExpiresAt||0)<=now||Number(profile.resetOtpAttempts||0)>=5){clearOtpFields(profile);await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),user.id).run();return json(generic,400);}
 const candidate=await hmac(env.JWT_SECRET,"roomiematch-password-reset:"+user.id+":"+email+":"+code);
 if(!constantTimeTextEqual(candidate,profile.resetOtpHash)){profile.resetOtpAttempts=Number(profile.resetOtpAttempts||0)+1;if(profile.resetOtpAttempts>=5)clearOtpFields(profile);await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),user.id).run();return json(generic,400);}
 const resetToken=await signToken({uid:user.id,tv:Number(user.token_version||0),scope:"password-reset",nonce:randomSecret()},env.JWT_SECRET,300);
 clearResetFields(profile);profile.resetTokenHash=await sha256(resetToken);profile.resetTokenExpiresAt=now+300000;
 await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),user.id).run();
 return json({success:true,resetToken});
}
async function completePasswordReset(db,env,body){
 const password=String(body.password||""),resetToken=String(body.resetToken||"");
 if(!pwOk(password))return json({error:"Use a passphrase of at least 15 characters (maximum 128)."},400);
 const payload=await verifyToken(resetToken,env.JWT_SECRET);if(!payload||payload.scope!=="password-reset"||!payload.uid)return json({error:"Your verification has expired. Request a new code."},401);
 const user=await db.prepare("SELECT id,email,token_version,data_json FROM users WHERE id=? LIMIT 1").bind(payload.uid).first();
 if(!user||Number(user.token_version||0)!==Number(payload.tv||0))return json({error:"Your verification has expired. Request a new code."},401);
 const profile=JSON.parse(user.data_json||"{}");
 if(Number(profile.resetTokenExpiresAt||0)<=Date.now()||!constantTimeTextEqual(profile.resetTokenHash,await sha256(resetToken)))return json({error:"Your verification has expired. Request a new code."},401);
 const consumedResetHash=profile.resetTokenHash;const passHash=await hashPassword(password);clearResetFields(profile);const update=await db.prepare("UPDATE users SET pass_hash=?,fails=0,lock_until=0,token_version=COALESCE(token_version,0)+1,data_json=? WHERE id=? AND token_version=? AND json_extract(data_json,'$.resetTokenHash')=? AND CAST(json_extract(data_json,'$.resetTokenExpiresAt') AS INTEGER)>?").bind(passHash,JSON.stringify(profile),user.id,Number(user.token_version||0),consumedResetHash,Date.now()).run();if(Number.isFinite(update?.meta?.changes)&&update.meta.changes!==1)return json({error:"Your verification has expired. Request a new code."},401);
 if(user.email)await sendTransactionalEmail(env,user.email,"Your RoomieMatch password was changed","Your RoomieMatch password was successfully changed. If you did not make this change, contact RoomieMatch support immediately.","<p>Your RoomieMatch password was successfully changed.</p><p>If you did not make this change, contact RoomieMatch support immediately.</p>","password-changed/"+user.id+"/"+randomSecret());
 return json({success:true});
}
export async function handleAuth(request,env,path){const db=env.roomiematch_db,method=request.method;let body={};if(method==="POST"){try{body=await request.json();}catch{return json({error:"Invalid request body."},400);}}
 if(path==="/api/auth/config"&&method==="GET")return json({googleClientId:env.GOOGLE_CLIENT_ID||"",turnstileSiteKey:env.TURNSTILE_SITE_KEY||""});
 if(path==="/api/auth/password-signup"&&method==="POST"){
  const email=String(body.email||"").trim().toLowerCase(),password=String(body.password||"");
  if(!email||email.length>254||!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))return json({error:"Enter a valid email address."},400);
  if(!pwOk(password))return json({error:"Use a passphrase of at least 15 characters (maximum 128)."},400);
  const challenge=await verifyTurnstile(env,request,body.turnstileToken);if(!challenge.ok)return json({error:challenge.error},challenge.status);
  const emailBucket=await sha256(email);
  if(!await rateLimit(db,request,"password-signup:"+emailBucket,5,3600000)||!await rateLimit(db,request,"password-signup-account:"+emailBucket,5,3600000,true))return json({error:"Too many account creation attempts. Please wait and try again."},429);
  if(adminEmails(env).includes(email))return json({error:"This email cannot be registered through public sign-up."},403);
  const existing=await db.prepare("SELECT id FROM users WHERE lower(email)=? LIMIT 1").bind(email).first();
  if(existing)return json({error:"An account with this email already exists. Please sign in instead."},409);
  const passHash=await hashPassword(password),profile=initialProfile("New member","","","");
  const id=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM users").first()).id);
  try{await db.prepare("INSERT INTO users(id,email,pass_hash,fails,lock_until,token_version,data_json) VALUES(?,?,?,0,0,0,?)").bind(id,email,passHash,JSON.stringify(profile)).run();}
  catch(error){const duplicate=await db.prepare("SELECT id FROM users WHERE lower(email)=? LIMIT 1").bind(email).first();if(duplicate)return json({error:"An account with this email already exists. Please sign in instead."},409);throw error;}
  const user=await db.prepare("SELECT id,email,token_version,data_json FROM users WHERE id=?").bind(id).first();
  const token=await signToken({uid:id,tv:Number(user.token_version||0)},env.JWT_SECRET);
  return sessionJson({user:roleUser(user,env)},token);
 }
 if(path==="/api/auth/password-login"&&method==="POST"){
  const email=String(body.email||"").trim().toLowerCase(),password=String(body.password||"");
  const generic={error:"Email or password is incorrect."};
  if(!email||email.length>254||!password||password.length>128)return json(generic,401);
  const challenge=await verifyTurnstile(env,request,body.turnstileToken);if(!challenge.ok)return json({error:challenge.error},challenge.status);
  const emailBucket=await sha256(email);
  if(!await rateLimit(db,request,"password-login:"+emailBucket,8,900000))return json(generic,429);
  if(!await rateLimit(db,request,"account:"+emailBucket,20,900000,true))return json(generic,429);
  // The administrator allowlist is checked before querying D1 or verifying a password.
  if(adminEmails(env).includes(email)){
   const u=await db.prepare("SELECT id,email,pass_hash,token_version,data_json FROM users WHERE lower(email)=? LIMIT 1").bind(email).first();
   if(!u?.pass_hash||!await verifyPassword(password,u.pass_hash))return json(generic,401);
   if(!String(u.pass_hash).startsWith("pbkdf2$600000$")){const upgraded=await hashPassword(password);await db.prepare("UPDATE users SET pass_hash=? WHERE id=?").bind(upgraded,u.id).run();}
   const token=await signToken({uid:u.id,tv:Number(u.token_version||0)},env.JWT_SECRET);
   return sessionJson({user:roleUser(u,env)},token);
  }
  const u=await db.prepare("SELECT id,email,pass_hash,token_version,data_json FROM users WHERE lower(email)=? LIMIT 1").bind(email).first();
  if(!u?.pass_hash||!await verifyPassword(password,u.pass_hash))return json(generic,401);
  if(!String(u.pass_hash).startsWith("pbkdf2$600000$")){const upgraded=await hashPassword(password);await db.prepare("UPDATE users SET pass_hash=? WHERE id=?").bind(upgraded,u.id).run();}
  const token=await signToken({uid:u.id,tv:Number(u.token_version||0)},env.JWT_SECRET);
  return sessionJson({user:roleUser(u,env)},token);
 }
 if(path==="/api/auth/password-reset/request"&&method==="POST")return await requestPasswordReset(db,request,env,body);
 if(path==="/api/auth/password-reset/verify"&&method==="POST")return await verifyPasswordResetCode(db,request,env,body);
 if(path==="/api/auth/password-reset/complete"&&method==="POST")return await completePasswordReset(db,env,body);
 if(path==="/api/auth/google"&&method==="POST"){
  if(!await rateLimit(db,request,"google-auth",20,900000))return json({error:"Too many sign-in attempts. Please wait and try again."},429);
  const challenge=await verifyTurnstile(env,request,body.turnstileToken);if(!challenge.ok)return json({error:challenge.error},challenge.status);
  const identity=await verifyGoogleCredential(env,body.credential);if(identity.error)return json({error:identity.error},identity.status);
  let u=await db.prepare("SELECT * FROM users WHERE lower(email)=?").bind(identity.email).first();
  let profile=u?JSON.parse(u.data_json||"{}"):null;
  const phone=String(body.phone||"").trim(),gender=String(body.gender||"");
  if(!profile||!validPhone(profile.phone)){
   if(!phone||!validPhone(phone))return json({profileRequired:true,name:profile?.name||identity.name,email:identity.email,error:"Add a valid international phone number to continue."});
   if(!["male","female"].includes(gender))return json({profileRequired:true,name:profile?.name||identity.name,email:identity.email,error:"Choose your gender to continue."});
   const duplicate=await db.prepare("SELECT id FROM users WHERE json_extract(data_json,'$.phone')=? AND id<>? LIMIT 1").bind(phone,u?.id||0).first();
   if(duplicate)return json({error:"That phone number is already associated with another RoomieMatch account."},409);
  }
  if(!u){
   profile=initialProfile(identity.name||"RoomieMatch user",gender,phone,identity.sub);
   const id=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM users").first()).id);
   await db.prepare("INSERT INTO users(id,email,pass_hash,fails,lock_until,token_version,data_json) VALUES(?,?,?,0,0,0,?)").bind(id,identity.email,"",JSON.stringify(profile)).run();
   u={id,email:identity.email,data_json:JSON.stringify(profile),token_version:0};
  }else{
   profile=profile||{};if(!validPhone(profile.phone)){profile.phone=phone;profile.phoneVerified=false;}
   if(!profile.gender)profile.gender=gender;
   profile.googleSub=identity.sub;profile.verified=1;if(!profile.name)profile.name=identity.name;
   await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),u.id).run();u={...u,data_json:JSON.stringify(profile)};
  }
  const token=await signToken({uid:u.id,tv:Number(u.token_version||0)},env.JWT_SECRET);
  return sessionJson({user:roleUser(u,env)},token);
 }
 if(path==="/api/auth/logout"&&method==="POST"){const session=await authenticate(request,env);if(session)await db.prepare("UPDATE users SET token_version=COALESCE(token_version,0)+1 WHERE id=?").bind(session.id).run();return json({success:true},200,{"Set-Cookie":"__Host-rm_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"});}
 if(path==="/api/auth/me"&&method==="GET"){const u=await authenticate(request,env);return u?json(roleUser(u,env)):json({error:"Please log in again."},401);}
 if(["/api/auth/login","/api/auth/signup","/api/auth/forgot","/api/auth/reset","/api/auth/verify","/api/auth/resend","/api/auth/admin-login","/api/auth/admin-password"].includes(path)&&method==="POST")return json({error:"Email/password authentication has been replaced by Google sign-in."},410);

 return json({error:"Not found"},404);
}
export const jsonResponse=json;
