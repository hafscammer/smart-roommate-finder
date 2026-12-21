import assert from 'node:assert/strict';
import { all, forCity, km, valid } from '../worker/places.js';
import { tags, topTags, match, rent, extract, moderate, suggest, status } from '../worker/ai.js';
import { hashPassword, verifyPassword, signToken, verifyToken, publicUser, publicProfile, handleAuth } from '../worker/auth.js';
import { handleTaste } from '../worker/taste.js';
import { handlePublicPeople } from '../worker/people.js';
import bcrypt from 'bcryptjs';
assert.equal(all.length,40);
assert.equal(forCity('faisalabad').length,8);
assert.equal(valid('fsd-d-ground'),true);
assert.equal(valid('not-a-place'),false);
assert.ok(km('fsd-madina-town','fsd-d-ground')>0);
const a={id:1,name:'A',city:'Faisalabad',min:120,max:250,sleep:2,clean:5,guests:2,noise:2,smoke:0,pets:0,nosmoke:1,nopets:0,type:'room',beds:1,area:'fsd-madina-town',anchor:'fsd-uaf',w:{sleep:3,clean:3,guests:2,noise:2},bio:'University student, early riser and enjoys cooking.'};
const b={...a,id:2,name:'B',area:'fsd-d-ground'};
assert.equal(typeof match(a,b).s,'number');
assert.ok(topTags(a).length<=2);
assert.equal(rent(a).engine,'rules');
assert.equal(extract('I am a software developer.').profession,'Software developer');
assert.equal(moderate('Hello, nice to meet you.').action,'allow');
assert.equal(moderate('Send me money for a guaranteed profit').action,'block');
assert.ok(suggest('hello',a).suggestions.length>0);
assert.equal(status().mlInference,false);
const encoded=await hashPassword('FixturePassphraseForTests!');assert.ok(encoded.startsWith('pbkdf2$600000$'));assert.equal(await verifyPassword('FixturePassphraseForTests!',encoded),true);assert.equal(await verifyPassword('wrong',encoded),false);
const legacy=await bcrypt.hash('FixturePass123!',4);assert.equal(await verifyPassword('FixturePass123!',legacy),true);
const jwt=await signToken({uid:42,tv:0},'unit-test-secret-at-least-32-characters');assert.equal((await verifyToken(jwt,'unit-test-secret-at-least-32-characters')).uid,42);assert.equal(await verifyToken(jwt,'wrong-secret'),null);
const safe=publicUser({id:42,email:'fixture@example.test',data_json:JSON.stringify({id:42,name:'Fixture User',passHash:'hidden',saved:[1],blocked:[2]})});assert.equal(safe.id,42);assert.equal(safe.email,'fixture@example.test');assert.equal('passHash' in safe,false);
const male=publicUser({id:43,email:'male@example.test',data_json:JSON.stringify({gender:'male'})});assert.equal(male.gender,'male');
const female=publicUser({id:44,email:'female@example.test',data_json:JSON.stringify({gender:'female'})});assert.equal(female.gender,'female');
const legacyUser=publicUser({id:45,email:'legacy@example.test',data_json:JSON.stringify({gender:'woman'})});assert.equal(legacyUser.gender,'female');
const unsupported=publicUser({id:46,email:'legacy-nb@example.test',data_json:JSON.stringify({gender:'nonbinary'})});assert.equal(unsupported.gender,'');
const publicRows=[
 {id:48,email:'public@example.test',data_json:JSON.stringify({name:'Public Listing',done:1,city:'Faisalabad',gender:'male',phone:'+923001234567',googleSub:'private-google-sub',pass_hash:'private-hash',bio:'A friendly student looking for a quiet home.',role:'seeker',type:'room',beds:1,min:20000,max:40000})},
 {id:49,email:'admin@example.test',data_json:JSON.stringify({name:'Private Admin',done:1,city:'Faisalabad',gender:'male'})}
];
const publicEnv={ADMIN_EMAILS:'admin@example.test',roomiematch_db:{prepare:()=>({all:async()=>({results:publicRows})})}};
const publicListResponse=await handlePublicPeople(new Request('https://test.local/api/public/people'),publicEnv,'/api/public/people');
const publicList=await publicListResponse.json();assert.equal(publicList.length,1);assert.equal(publicList[0].publicView,true);assert.equal('email' in publicList[0],false);assert.equal('phone' in publicList[0],false);assert.equal('googleSub' in publicList[0],false);assert.equal('pass_hash' in publicList[0],false);
const tasteRow={id:42,email:'fixture@example.test',data_json:JSON.stringify({name:'Fixture User',city:'Faisalabad',min:30000,max:60000,sleep:3,clean:3,guests:3,noise:3,type:'room',beds:1,furn:0,smoke:0,pets:0,wfh:0,veg:0,w:{sleep:3,clean:3,guests:3,noise:3},bio:'A friendly student looking for a quiet home.'})};
const tasteEnv={roomiematch_db:{prepare:()=>({bind:(...args)=>({run:async()=>{if(args.length) tasteRow.data_json=args[0];return {success:true};}})})}};
const privateProfile=publicProfile({id:42,email:'fixture@example.test',data_json:JSON.stringify({name:'Fixture User',interests:['private hobby']})});assert.equal('interests' in privateProfile,false);
const interestPut=await handleTaste(new Request('https://test.local/api/taste/interests',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({interests:['Gaming','Cooking',' gaming ','Hiking','x']})}),tasteEnv,'/api/taste/interests',tasteRow);
assert.deepEqual((await interestPut.json()).interests,['Gaming','Cooking','Hiking']);
const interestGet=await handleTaste(new Request('https://test.local/api/taste/interests'),tasteEnv,'/api/taste/interests',tasteRow);
assert.deepEqual((await interestGet.json()).interests,['Gaming','Cooking','Hiking']);
const invalidInterest=await handleTaste(new Request('https://test.local/api/taste/interests',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({interests:'not-an-array'})}),tasteEnv,'/api/taste/interests',tasteRow);
assert.equal(invalidInterest.status,400);
const authRow={id:47,email:'admin@example.test',token_version:0,data_json:JSON.stringify({name:'Admin Fixture'})};
const authEnv={JWT_SECRET:'unit-test-secret-at-least-32-characters',ADMIN_EMAILS:'admin@example.test',roomiematch_db:{prepare:()=>({bind:()=>({first:async()=>authRow})})}};
const deniedDbCalls=[];
const deniedAdminEnv={...authEnv,TURNSTILE_SECRET_KEY:'turnstile-test',roomiematch_db:{prepare:(sql)=>{deniedDbCalls.push(sql);return {run:async()=>({success:true}),bind:()=>({first:async()=>null,run:async()=>({success:true})})};}}};
const originalFetch=globalThis.fetch;
globalThis.fetch=async()=>Response.json({success:true});
const nonAllowlistedAdmin=await handleAuth(new Request('https://test.local/api/auth/password-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'not-admin@example.test',password:'AnyPassphraseForFixture!',turnstileToken:'valid'})}),deniedAdminEnv,'/api/auth/password-login');
assert.equal(nonAllowlistedAdmin.status,401);
assert.deepEqual(await nonAllowlistedAdmin.json(),{error:'Email or password is incorrect.'});
assert.ok(deniedDbCalls.some(sql=>sql.includes('SELECT id,email,pass_hash')));
const adminPasswordHash=await hashPassword('AdminFixture123!');
const adminLoginRow={id:47,email:'admin@example.test',pass_hash:adminPasswordHash,token_version:0,data_json:JSON.stringify({name:'Admin Fixture'})};
const adminLoginEnv={JWT_SECRET:authEnv.JWT_SECRET,ADMIN_EMAILS:' Admin@Example.Test ',TURNSTILE_SECRET_KEY:'turnstile-test',roomiematch_db:{prepare:(sql)=>({
 run:async()=>({success:true}),
 bind:(...args)=>({first:async()=>sql.includes('SELECT count,reset_at')?null:adminLoginRow,run:async()=>({success:true})})
})}};
const badAdminPassword=await handleAuth(new Request('https://test.local/api/auth/password-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.test',password:'WrongPassword123!',turnstileToken:'valid'})}),adminLoginEnv,'/api/auth/password-login');
assert.equal(badAdminPassword.status,401);
assert.deepEqual(await badAdminPassword.json(),{error:'Email or password is incorrect.'});
const goodAdminPassword=await handleAuth(new Request('https://test.local/api/auth/password-login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:' ADMIN@example.test ',password:'AdminFixture123!',turnstileToken:'valid'})}),adminLoginEnv,'/api/auth/password-login');
assert.equal(goodAdminPassword.status,200);
const goodAdminBody=await goodAdminPassword.json();assert.equal(goodAdminBody.user.isAdmin,true);assert.equal('token' in goodAdminBody,false);assert.ok(goodAdminPassword.headers.get('set-cookie').includes('__Host-rm_session='));
const adminJwt=await signToken({uid:47,tv:0},authEnv.JWT_SECRET);
const adminMe=await handleAuth(new Request('https://test.local/api/auth/me',{headers:{cookie:'__Host-rm_session='+adminJwt}}),authEnv,'/api/auth/me');
assert.equal((await adminMe.json()).isAdmin,true);
const stateResponse=await handleTaste(new Request('https://test.local/api/taste/state'),tasteEnv,'/api/taste/state',tasteRow);
assert.equal((await stateResponse.json()).n,0);
const nextResponse=await handleTaste(new Request('https://test.local/api/taste/next',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),tasteEnv,'/api/taste/next',tasteRow);
const nextBody=await nextResponse.json();assert.ok(nextBody.example.id<0);assert.ok(Array.isArray(nextBody.example.tags));
const answerResponse=await handleTaste(new Request('https://test.local/api/taste/answer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({example:nextBody.example,answer:true})}),tasteEnv,'/api/taste/answer',tasteRow);
assert.equal((await answerResponse.json()).n,1);

let capturedOtp="";
const otpUser={id:81,email:"reset@example.test",token_version:0,data_json:JSON.stringify({name:"Reset Fixture",googleSub:"existing-google-sub"})};
const otpDb={prepare:(sql)=>({bind:(...args)=>({
 first:async()=>sql.includes("SELECT count,reset_at")?null:sql.includes("WHERE lower(email)=?")?otpUser:sql.includes("WHERE id=?")?otpUser:null,
 run:async()=>{if(sql.startsWith("UPDATE users SET data_json=?"))otpUser.data_json=args[0];if(sql.startsWith("UPDATE users SET pass_hash=?")){otpUser.pass_hash=args[0];otpUser.token_version=Number(otpUser.token_version||0)+1;otpUser.data_json=args[1];}return {success:true};}
})})};
const otpEnv={...authEnv,TURNSTILE_SECRET_KEY:"turnstile-test",MAIL_FROM:"RoomieMatch <security@example.test>",RESEND_API_KEY:"re_test_key",roomiematch_db:otpDb};
globalThis.fetch=async(url,options={})=>{
 if(String(url).includes("challenges.cloudflare.com"))return Response.json({success:true});
 if(String(url).includes("api.resend.com")){const payload=JSON.parse(options.body);const match=payload.text.match(/code is ([0-9]{8})/);capturedOtp=match?.[1]||"";return Response.json({id:"email-test-id"});}
 throw new Error("Unexpected external request in OTP smoke test");
};
const otpRequest=await handleAuth(new Request("https://test.local/api/auth/password-reset/request",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"reset@example.test",turnstileToken:"valid"})}),otpEnv,"/api/auth/password-reset/request");
assert.equal(otpRequest.status,200);assert.equal((await otpRequest.json()).success,true);assert.match(capturedOtp,/^[0-9]{8}$/);
const otpVerify=await handleAuth(new Request("https://test.local/api/auth/password-reset/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"reset@example.test",code:capturedOtp})}),otpEnv,"/api/auth/password-reset/verify");
assert.equal(otpVerify.status,200);const otpVerified=await otpVerify.json();assert.ok(otpVerified.resetToken);
const otpReplay=await handleAuth(new Request("https://test.local/api/auth/password-reset/verify",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:"reset@example.test",code:capturedOtp})}),otpEnv,"/api/auth/password-reset/verify");
assert.equal(otpReplay.status,400);
const completeReset=await handleAuth(new Request("https://test.local/api/auth/password-reset/complete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({resetToken:otpVerified.resetToken,password:"NewRoomieMatchPassphrase!2026"})}),otpEnv,"/api/auth/password-reset/complete");
assert.equal(completeReset.status,200);assert.equal(await verifyPassword("NewRoomieMatchPassphrase!2026",otpUser.pass_hash),true);assert.equal(otpUser.token_version,1);
const replayReset=await handleAuth(new Request("https://test.local/api/auth/password-reset/complete",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({resetToken:otpVerified.resetToken,password:"AnotherRoomieMatchPassphrase!2026"})}),otpEnv,"/api/auth/password-reset/complete");
assert.equal(replayReset.status,401);

globalThis.fetch=originalFetch;
console.log('RoomieMatch Cloudflare smoke tests passed.');
