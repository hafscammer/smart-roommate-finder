import bcrypt from "bcryptjs";
import {currencyForCountry} from "./currency.js";
import {sendWhatsAppOtp} from "./whatsapp.js";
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
const roleUser=(row,env)=>{const p=JSON.parse(row.data_json||"{}");return {...publicUser(row),phone:p.phone||"",phoneVerified:p.phoneVerified===true,isAdmin:adminEmails(env).includes(String(row.email||"").toLowerCase())};};
export function publicProfile(row){const p=publicUser(row);for(const key of ["email","saved","blocked","interests","termsVersion","termsAcceptedAt","publicListing","suspended","suspensionReason","suspendedAt","suspendedBy","deleted","deletedAt"])delete p[key];return p;}
export async function authenticate(request,env){const cookie=request.headers.get("cookie")||"",token=cookie.split(";").map(x=>x.trim()).find(x=>x.startsWith("__Host-rm_session="))?.slice("__Host-rm_session=".length)||"";const p=await verifyToken(token,env.JWT_SECRET);if(!p?.uid)return null;const row=await env.roomiematch_db.prepare("SELECT id,email,token_version,data_json FROM users WHERE id=?").bind(p.uid).first();if(!row||Number(row.token_version||0)!==Number(p.tv||0))return null;const profile=JSON.parse(row.data_json||"{}");if(profile.suspended===true||profile.deleted===true)return null;if(profile.phoneVerified!==true&&!adminEmails(env).includes(String(row.email||"").toLowerCase()))return null;return row;}
const pwOk=p=>typeof p==="string"&&p.length>=15&&p.length<=128&&new TextEncoder().encode(p).length<=1024;
let limitsReady=false;
async function rateLimit(db,request,key,max,windowMs,global=false){if(!limitsReady){await db.prepare("CREATE TABLE IF NOT EXISTS auth_limits (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL)").run();limitsReady=true;}const ip=request.headers.get("cf-connecting-ip")||"unknown",raw=global?key:`${ip}:${key}`,digest=await crypto.subtle.digest("SHA-256",enc.encode(raw)),bucket=hex(digest),now=Date.now(),row=await db.prepare("SELECT count,reset_at FROM auth_limits WHERE bucket=?").bind(bucket).first();if(!row||Number(row.reset_at)<=now){await db.prepare("INSERT INTO auth_limits(bucket,count,reset_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=1,reset_at=excluded.reset_at").bind(bucket,now+windowMs).run();return true;}if(Number(row.count)>=max)return false;await db.prepare("UPDATE auth_limits SET count=count+1 WHERE bucket=?").bind(bucket).run();return true;}
function validPhone(value){const phone=String(value||"").trim();if(!/^\+[1-9]\d{7,14}$/.test(phone))return false;const digits=phone.slice(1);if(/^([0-9])\1+$/.test(digits))return false;if(/^(?:0123456789|1234567890|9876543210)$/.test(digits.slice(-10)))return false;return true;}
async function verifyTurnstile(env,request,token){if(!env.TURNSTILE_SECRET_KEY)return {ok:false,status:503,error:"Turnstile is not configured yet."};if(!token)return {ok:false,status:400,error:"Complete the security check first."};try{const form=new URLSearchParams({secret:env.TURNSTILE_SECRET_KEY,response:String(token)}),ip=request.headers.get("cf-connecting-ip");if(ip)form.set("remoteip",ip);const response=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form});const result=await response.json();if(!result.success)return {ok:false,status:400,error:"Security check failed. Please try again."};if(env.TURNSTILE_HOSTNAME&&result.hostname!==env.TURNSTILE_HOSTNAME)return {ok:false,status:400,error:"Security check hostname mismatch."};return {ok:true};}catch{return {ok:false,status:503,error:"Could not validate the security check. Try again."};}}
async function verifyGoogleCredential(env,credential){if(!env.GOOGLE_CLIENT_ID)return {error:"Google sign-in is not configured yet.",status:503};if(!credential||String(credential).length>10000)return {error:"Google sign-in failed. Please try again.",status:400};try{const response=await fetch("https://oauth2.googleapis.com/tokeninfo?id_token="+encodeURIComponent(credential));if(!response.ok)return {error:"Google credential is invalid or expired.",status:401};const data=await response.json(),audience=String(data.aud||"");if(!["accounts.google.com","https://accounts.google.com"].includes(String(data.iss||""))||audience!==String(env.GOOGLE_CLIENT_ID)||Number(data.exp||0)<=Math.floor(Date.now()/1000)||data.email_verified!=="true"||!data.sub||!data.email)return {error:"Google could not verify this account.",status:401};return {sub:String(data.sub),email:String(data.email).trim().toLowerCase(),name:String(data.name||data.given_name||"").trim().slice(0,80)};}catch{return {error:"Google sign-in could not be verified. Try again.",status:503};}}
function initialProfile(name,gender,phone,googleSub){return {name,termsVersion:"",termsAcceptedAt:null,publicListing:false,age:22,city:"",country:"PK",currency:"PKR",gender,gender_preference:"any",area:"",anchor:"",min:30000,max:80000,min_usd:107,max_usd:286,sleep:3,clean:3,guests:3,noise:3,smoke:0,pets:0,nosmoke:0,nopets:0,role:"seeker",type:"room",beds:1,furn:0,bio:"",profession:"",photo:"",w:{sleep:3,clean:3,guests:2,noise:2},saved:[],blocked:[],movein:"",stay:"6",done:0,verified:1,phone,phoneVerified:false,googleSub,createdAt:new Date().toISOString()};}


function cookieValue(request,name){return String(request.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(name+"="))?.slice(name.length+1)||"";}
function secureSessionJson(data,sessionToken,deviceToken){const response=sessionJson(data,sessionToken),headers=new Headers(response.headers);headers.append("Set-Cookie","__Host-rm_device="+deviceToken+"; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax");return new Response(response.body,{status:response.status,headers});}
function clearAuthCookies(data={success:true}){const response=json(data,200,{"Set-Cookie":"__Host-rm_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"}),headers=new Headers(response.headers);headers.append("Set-Cookie","__Host-rm_device=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax");return new Response(response.body,{status:response.status,headers});}
function generateOtp(){const limit=Math.floor(0x100000000/1000000)*1000000;let value;do{value=crypto.getRandomValues(new Uint32Array(1))[0];}while(value>=limit);return String(value%1000000).padStart(6,"0");}
async function issueOtp(db,request,env,{userId,email,googleSub,phone,purpose,profile}){
 if(!env.OTP_PEPPER)return {ok:false,status:503,error:"WhatsApp verification is not configured."};
 if(!await rateLimit(db,request,"otp-phone:"+phone,5,3600000,true)||!await rateLimit(db,request,"otp-ip",10,3600000))return {ok:false,status:429,error:"Too many verification messages. Please wait before trying again."};
 const now=Date.now(),challengeId=randomSecret(),code=generateOtp(),otpHash=await hmac(env.OTP_PEPPER,challengeId+":"+code),expires=now+300000;
 await db.prepare("INSERT INTO otp_challenges(challenge_id,user_id,email,google_sub,phone_e164,purpose,otp_hash,profile_json,attempts,max_attempts,send_count,last_sent_at,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,0,5,1,?,?,?)").bind(challengeId,userId||null,email,googleSub,phone,purpose,otpHash,JSON.stringify(profile||{}),now,expires,now).run();
 const sent=await sendWhatsAppOtp(env,phone,code);
 if(!sent.ok){await db.prepare("DELETE FROM otp_challenges WHERE challenge_id=?").bind(challengeId).run();return {ok:false,status:sent.configured?502:503,error:sent.error};}
 return {ok:true,challengeId,maskedPhone:phone.slice(0,4)+"••••"+phone.slice(-2),purpose,expiresAt:expires};
}
async function finishOtp(db,env,challenge,request){
 const now=Date.now(),profile=JSON.parse(challenge.profile_json||"{}");let user;
 if(challenge.purpose==="signup"){
  const duplicate=await db.prepare("SELECT id FROM users WHERE lower(email)=? OR json_extract(data_json, '$.phone')=? LIMIT 1").bind(challenge.email.toLowerCase(),challenge.phone_e164).first();
  if(duplicate)return json({error:"This email or phone number is already registered. Sign in instead."},409);
  profile.phone=challenge.phone_e164;profile.phoneVerified=true;profile.googleSub=challenge.google_sub;profile.verified=1;
  const id=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM users").first()).id);
  await db.prepare("INSERT INTO users(id,email,pass_hash,fails,lock_until,token_version,data_json) VALUES(?,?,?,0,0,0,?)").bind(id,challenge.email,"",JSON.stringify(profile)).run();
  user={id,email:challenge.email,data_json:JSON.stringify(profile),token_version:0};
 }else{
  user=await db.prepare("SELECT id,email,token_version,data_json FROM users WHERE lower(email)=?").bind(challenge.email.toLowerCase()).first();
  if(!user)return json({error:"Account could not be verified. Please sign in again."},401);
  const current=JSON.parse(user.data_json||"{}");
  if(current.googleSub&&current.googleSub!==challenge.google_sub)return json({error:"Account identity changed. Please sign in again."},401);
  current.googleSub=challenge.google_sub;current.phone=challenge.phone_e164;current.phoneVerified=true;current.verified=1;
  await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(current),user.id).run();user={...user,data_json:JSON.stringify(current)};
 }
 const deviceToken=randomSecret()+randomSecret(),deviceHash=await sha256(deviceToken),deviceId=randomSecret(),ua=String(request.headers.get("user-agent")||"Unknown device").replace(/[\r\n\t]/g," ").slice(0,120);
 await db.prepare("DELETE FROM trusted_devices WHERE user_id=? AND id IN (SELECT id FROM trusted_devices WHERE user_id=? AND revoked_at IS NULL ORDER BY last_used_at DESC LIMIT -1 OFFSET 9)").bind(user.id,user.id).run();
 await db.prepare("INSERT INTO trusted_devices(id,user_id,token_hash,device_label,created_at,last_used_at,expires_at,revoked_at) VALUES(?,?,?,?,?,?,?,NULL)").bind(deviceId,user.id,deviceHash,ua,now,now,now+30*86400000).run();
 const session=await signToken({uid:user.id,tv:Number(user.token_version||0)},env.JWT_SECRET);
 return secureSessionJson({user:roleUser(user,env),trustedDevice:true},session,deviceToken);
}

export async function handleAuth(request,env,path){const db=env.roomiematch_db,method=request.method,origin=request.headers.get("Origin"),disabled=["/api/auth/password-signup","/api/auth/password-login","/api/auth/password-reset/request","/api/auth/password-reset/verify","/api/auth/password-reset/complete","/api/auth/login","/api/auth/signup","/api/auth/forgot","/api/auth/reset","/api/auth/verify","/api/auth/resend","/api/auth/admin-login","/api/auth/admin-password"];if(method==="POST"&&disabled.includes(path))return json({error:"Google sign-in is required. Email and password authentication is disabled."},410);let body={};if(method==="POST"&&path!=="/api/auth/logout"){try{body=await request.json();}catch{return json({error:"Invalid request body."},400);}}
 if(["POST","PUT","PATCH","DELETE"].includes(method)&&origin){try{if(new URL(origin).origin!==new URL(request.url).origin)return json({error:"Cross-origin request blocked."},403);}catch{return json({error:"Invalid request origin."},403);}}
 if(path==="/api/auth/config"&&method==="GET")return json({googleClientId:env.GOOGLE_CLIENT_ID||"",turnstileSiteKey:env.TURNSTILE_SITE_KEY||""});
 if(path==="/api/auth/google"&&method==="POST"){
  if(!await rateLimit(db,request,"google-auth",20,900000))return json({error:"Too many sign-in attempts. Please wait and try again."},429);
  const challenge=await verifyTurnstile(env,request,body.turnstileToken);if(!challenge.ok)return json({error:challenge.error},challenge.status);
  const identity=await verifyGoogleCredential(env,body.credential);if(identity.error)return json({error:identity.error},identity.status);
  let u=await db.prepare("SELECT * FROM users WHERE lower(email)=?").bind(identity.email).first();
  let profile=u?JSON.parse(u.data_json||"{}"):null;
  if(u&&profile?.googleSub&&profile.googleSub!==identity.sub)return json({error:"This Google identity is not linked to this RoomieMatch account."},403);
  if(profile?.suspended===true||profile?.deleted===true)return json({error:"This account is currently unavailable. Contact RoomieMatch support if you believe this is a mistake."},403);
  const phone=String(body.phone||"").trim(),gender=String(body.gender||""),isAdminEmail=adminEmails(env).includes(identity.email);
  if(!isAdminEmail&&(!profile||!validPhone(profile.phone))){
   if(!phone||!validPhone(phone))return json({profileRequired:true,name:profile?.name||identity.name,email:identity.email,error:"Add a valid international phone number to continue."});
   if(!["male","female"].includes(gender))return json({profileRequired:true,name:profile?.name||identity.name,email:identity.email,error:"Choose your gender to continue."});
   const duplicate=await db.prepare("SELECT id FROM users WHERE json_extract(data_json,'$.phone')=? AND id<>? LIMIT 1").bind(phone,u?.id||0).first();
   if(duplicate)return json({error:"That phone number is already associated with another RoomieMatch account."},409);
  }
  if(!u){
   profile=initialProfile(identity.name||"RoomieMatch user",gender,phone,identity.sub);
   if(isAdminEmail){
    const id=Number((await db.prepare("SELECT COALESCE(MAX(id),0)+1 AS id FROM users").first()).id);
    await db.prepare("INSERT INTO users(id,email,pass_hash,fails,lock_until,token_version,data_json) VALUES(?,?,?,0,0,0,?)").bind(id,identity.email,"",JSON.stringify(profile)).run();
    u={id,email:identity.email,data_json:JSON.stringify(profile),token_version:0};
   }
  }else{
   profile=profile||{};if(!validPhone(profile.phone)){profile.phone=phone;profile.phoneVerified=false;}
   if(!profile.gender)profile.gender=gender;
   profile.googleSub=identity.sub;profile.verified=1;if(!profile.name)profile.name=identity.name;
   await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(profile),u.id).run();u={...u,data_json:JSON.stringify(profile)};
  }

  if(isAdminEmail){const token=await signToken({uid:u.id,tv:Number(u.token_version||0)},env.JWT_SECRET);return sessionJson({user:roleUser(u,env)},token);}
  const currentProfile=u?JSON.parse(u.data_json||"{}"):profile;
  if(u&&currentProfile.phoneVerified===true){
   const deviceToken=cookieValue(request,"__Host-rm_device");
   if(deviceToken){const deviceHash=await sha256(deviceToken),trusted=await db.prepare("SELECT id FROM trusted_devices WHERE user_id=? AND token_hash=? AND revoked_at IS NULL AND expires_at>?").bind(u.id,deviceHash,Date.now()).first();
    if(trusted){await db.prepare("UPDATE trusted_devices SET last_used_at=? WHERE id=?").bind(Date.now(),trusted.id).run();const token=await signToken({uid:u.id,tv:Number(u.token_version||0)},env.JWT_SECRET);return sessionJson({user:roleUser(u,env),trustedDevice:true},token);}
   }
  }
  const pendingProfile=currentProfile;
  const otp=await issueOtp(db,request,env,{userId:u?.id||null,email:identity.email,googleSub:identity.sub,phone:pendingProfile.phone,purpose:u?"login":"signup",profile:pendingProfile});
  if(!otp.ok)return json({error:otp.error},otp.status);
  return json({otpRequired:true,challengeId:otp.challengeId,maskedPhone:otp.maskedPhone,purpose:otp.purpose,expiresAt:otp.expiresAt});
 }

 if(path==="/api/auth/otp/verify"&&method==="POST"){
  const challengeId=String(body.challengeId||""),code=String(body.code||"").trim();if(!/^[a-f0-9]{48}$/.test(challengeId)||!/^[0-9]{6}$/.test(code))return json({error:"Enter the six-digit verification code."},400);
  const challenge=await db.prepare("SELECT * FROM otp_challenges WHERE challenge_id=?").bind(challengeId).first();
  if(!challenge||challenge.consumed_at||Number(challenge.expires_at)<=Date.now())return json({error:"This verification code has expired. Request a new one."},410);
  if(Number(challenge.attempts)>=Number(challenge.max_attempts))return json({error:"Too many incorrect codes. Request a new one."},429);
  const candidate=await hmac(env.OTP_PEPPER||"",challengeId+":"+code),a=enc.encode(candidate),b=enc.encode(challenge.otp_hash||"");let diff=a.length^b.length;for(let i=0;i<Math.min(a.length,b.length);i++)diff|=a[i]^b[i];
  if(diff!==0){const attempts=Number(challenge.attempts)+1;await db.prepare("UPDATE otp_challenges SET attempts=attempts+1,consumed_at=CASE WHEN attempts+1>=max_attempts THEN ? ELSE consumed_at END WHERE challenge_id=? AND consumed_at IS NULL").bind(Date.now(),challengeId).run();return json({error:attempts>=Number(challenge.max_attempts)?"Too many incorrect codes. Request a new one.":"That code is incorrect. Please try again.",attemptsRemaining:Math.max(0,Number(challenge.max_attempts)-attempts)},attempts>=Number(challenge.max_attempts)?429:400);}
  const consumed=await db.prepare("UPDATE otp_challenges SET consumed_at=? WHERE challenge_id=? AND consumed_at IS NULL AND expires_at>? AND attempts<max_attempts").bind(Date.now(),challengeId,Date.now()).run();if(!Number(consumed.meta?.changes||0))return json({error:"This code has already been used or has expired."},409);
  return await finishOtp(db,env,challenge,request);
 }
 if(path==="/api/auth/otp/resend"&&method==="POST"){
  const challengeId=String(body.challengeId||"");const challenge=await db.prepare("SELECT * FROM otp_challenges WHERE challenge_id=?").bind(challengeId).first();
  if(!challenge||challenge.consumed_at||Number(challenge.expires_at)<=Date.now())return json({error:"This verification request has expired. Start again."},410);
  const now=Date.now();
  if(!await rateLimit(db,request,"otp-phone:"+challenge.phone_e164,5,3600000,true)||!await rateLimit(db,request,"otp-ip",10,3600000))return json({error:"Too many verification messages. Please wait."},429);
  const code=generateOtp(),otpHash=await hmac(env.OTP_PEPPER||"",challengeId+":"+code);
  const reserved=await db.prepare("UPDATE otp_challenges SET otp_hash=?,send_count=send_count+1,last_sent_at=?,expires_at=? WHERE challenge_id=? AND consumed_at IS NULL AND last_sent_at<=? AND send_count<5").bind(otpHash,now,now+300000,challengeId,now-60000).run();
  if(!Number(reserved.meta?.changes||0))return json({error:"Please wait before requesting another code, or start again if the resend limit was reached."},429);
  const sent=await sendWhatsAppOtp(env,challenge.phone_e164,code);
  if(!sent.ok){await db.prepare("UPDATE otp_challenges SET consumed_at=? WHERE challenge_id=? AND consumed_at IS NULL").bind(Date.now(),challengeId).run();return json({error:sent.error},sent.configured?502:503);}
  return json({success:true,expiresAt:now+300000});
 }
 if(path==="/api/auth/devices"&&method==="GET"){const user=await authenticate(request,env);if(!user)return json({error:"Please log in again."},401);const rows=await db.prepare("SELECT id,device_label,created_at,last_used_at,expires_at FROM trusted_devices WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY last_used_at DESC").bind(user.id,Date.now()).all();return json({devices:rows.results||[]});}
 const revokeDevice=path.match(/^\/api\/auth\/devices\/([a-f0-9]{48})$/);
 if(revokeDevice&&method==="DELETE"){const user=await authenticate(request,env);if(!user)return json({error:"Please log in again."},401);const device=await db.prepare("SELECT token_hash FROM trusted_devices WHERE id=? AND user_id=? AND revoked_at IS NULL").bind(revokeDevice[1],user.id).first();await db.prepare("UPDATE trusted_devices SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL").bind(Date.now(),revokeDevice[1],user.id).run();const currentToken=cookieValue(request,"__Host-rm_device"),currentHash=currentToken?await sha256(currentToken):"";if(device&&currentHash&&device.token_hash===currentHash){await db.prepare("UPDATE users SET token_version=COALESCE(token_version,0)+1 WHERE id=?").bind(user.id).run();return clearAuthCookies({success:true,currentDeviceRevoked:true});}return json({success:true});}
 if(path==="/api/auth/logout-all"&&method==="POST"){const user=await authenticate(request,env);if(user)await db.batch([db.prepare("UPDATE users SET token_version=COALESCE(token_version,0)+1 WHERE id=?").bind(user.id),db.prepare("UPDATE trusted_devices SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL").bind(Date.now(),user.id)]);return clearAuthCookies({success:true});}

 if(path==="/api/auth/logout"&&method==="POST"){const session=await authenticate(request,env);if(session)await db.prepare("UPDATE users SET token_version=COALESCE(token_version,0)+1 WHERE id=?").bind(session.id).run();return json({success:true},200,{"Set-Cookie":"__Host-rm_session=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax"});}
 if(path==="/api/auth/me"&&method==="GET"){const u=await authenticate(request,env);return u?json(roleUser(u,env)):json({error:"Please log in again."},401);}

 return json({error:"Not found"},404);
}
export const jsonResponse=json;
