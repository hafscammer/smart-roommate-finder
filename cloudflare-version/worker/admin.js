const json=(data,status=200,headers={})=>Response.json(data,{status,headers:{"Cache-Control":"no-store",...headers}});
const adminSet=env=>new Set(String(env?.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean));
const maskPhone=value=>{const n=String(value||"");return n.length>8?n.slice(0,6)+"•".repeat(Math.max(3,n.length-8))+n.slice(-2):n?"••••":"";};
const csvCell=value=>{let s=String(value??"");if(/^[=+@\-\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';};
const csv=(name,rows,columns)=>new Response([columns.map(x=>csvCell(x[0])).join(","),...rows.map(r=>columns.map(x=>csvCell(x[1](r))).join(","))].join("\r\n"),{headers:{"Content-Type":"text/csv;charset=utf-8","Content-Disposition":'attachment; filename="'+name+'"',"Cache-Control":"no-store"}});
let schemaReady=false;
async function ensureTables(db){
 if(schemaReady)return;
 await db.batch([
  db.prepare("CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id INTEGER, detail TEXT, created_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS rm_cms_items (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', image_url TEXT NOT NULL DEFAULT '', cta_label TEXT NOT NULL DEFAULT '', cta_url TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 0, starts_at INTEGER, ends_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS rm_notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'announcement', created_at INTEGER NOT NULL, read_at INTEGER, created_by TEXT NOT NULL)")
 ]);
 await db.prepare("CREATE INDEX IF NOT EXISTS idx_rm_notifications_user ON rm_notifications(user_id,created_at DESC)").run();
 await db.prepare("DELETE FROM admin_audit WHERE created_at < ?").bind(Date.now()-180*86400000).run();
 schemaReady=true;
}
async function audit(db,actor,action,type,id,detail=""){
 await ensureTables(db);
 await db.prepare("INSERT INTO admin_audit(actor_email,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?)").bind(actor,action,type,id,String(detail).slice(0,500),Date.now()).run();
}
const parseRow=row=>{try{return JSON.parse(row.data_json||"{}")}catch{return {}}};
const safeUrl=value=>{const s=String(value||"").trim();if(!s)return "";try{const u=new URL(s);return ["https:","http:"].includes(u.protocol)?u.href:""}catch{return ""}};
async function handleExport(request,db){
 const dataset=new URL(request.url).searchParams.get("dataset")||"users";
 const specs={
  users:{sql:"SELECT id,email,data_json FROM users ORDER BY id",cols:[["User ID",r=>r.id],["Email",r=>r.email],["Name",r=>parseRow(r).name],["City",r=>parseRow(r).city],["Google verified",r=>parseRow(r).verified?"Yes":"No"],["Profile complete",r=>parseRow(r).done?"Yes":"No"],["Suspended",r=>parseRow(r).suspended?"Yes":"No"],["Public listing",r=>parseRow(r).publicListing?"Yes":"No"],["Joined",r=>parseRow(r).createdAt]]}},
  listings:{sql:"SELECT id,email,data_json FROM users ORDER BY id",filter:r=>{const p=parseRow(r);return p.done&&!p.deleted},cols:[["User ID",r=>r.id],["Role",r=>parseRow(r).role],["City",r=>parseRow(r).city],["Area",r=>parseRow(r).area],["Minimum rent",r=>parseRow(r).min],["Maximum rent",r=>parseRow(r).max],["Currency",r=>parseRow(r).currency],["Public",r=>parseRow(r).publicListing?"Yes":"No"],["Verified",r=>parseRow(r).verified?"Yes":"No"]]}},
  requests:{sql:"SELECT id,from_user,to_user,status,created_at FROM requests ORDER BY created_at DESC",cols:[["Request ID",r=>r.id],["From user ID",r=>r.from_user],["To user ID",r=>r.to_user],["Status",r=>r.status],["Created at",r=>new Date(r.created_at).toISOString()]]}},
  messages:{sql:"SELECT id,from_user,to_user,message_text,created_at FROM messages ORDER BY created_at DESC",cols:[["Message ID",r=>r.id],["From user ID",r=>r.from_user],["To user ID",r=>r.to_user],["Message",r=>r.message_text],["Created at",r=>new Date(r.created_at).toISOString()]]}},
  reports:{sql:"SELECT id,data_json FROM reports ORDER BY id DESC",cols:[["Report ID",r=>r.id],["Reporter user ID",r=>parseRow(r).by],["Target user ID",r=>parseRow(r).target],["Reason",r=>parseRow(r).reason],["Status",r=>parseRow(r).status||"open"],["Submitted at",r=>parseRow(r).at?new Date(parseRow(r).at).toISOString():""],["Resolution",r=>parseRow(r).resolution]]}},
  feedback:{sql:"SELECT id,by_user,target_user,value,created_at FROM feedback ORDER BY created_at DESC",cols:[["Feedback ID",r=>r.id],["User ID",r=>r.by_user],["Target user ID",r=>r.target_user],["Value",r=>r.value],["Created at",r=>new Date(r.created_at).toISOString()]]},\n  audit:{sql:"SELECT id,actor_email,action,target_type,target_id,detail,created_at FROM admin_audit ORDER BY created_at DESC",cols:[["Audit ID",r=>r.id],["Administrator",r=>r.actor_email],["Action",r=>r.action],["Target type",r=>r.target_type],["Target ID",r=>r.target_id],["Details",r=>r.detail],["Created at",r=>new Date(r.created_at).toISOString()]]}}
 };
 const spec=specs[dataset];if(!spec)return json({error:"Choose users, listings, requests, messages, reports, feedback or audit."},400);
 const result=await db.prepare(spec.sql).all(),rows=(result.results||[]).filter(spec.filter||(()=>true));
 return csv("roomiematch-"+dataset+"-"+new Date().toISOString().slice(0,10)+".csv",rows,spec.cols);
}
export async function handlePublicContent(env){
 try{await ensureTables(env.roomiematch_db);const now=Date.now(),r=await env.roomiematch_db.prepare("SELECT id,kind,title,body,image_url,cta_label,cta_url FROM rm_cms_items WHERE active=1 AND (starts_at IS NULL OR starts_at<=?) AND (ends_at IS NULL OR ends_at>=?) ORDER BY id DESC LIMIT 30").bind(now,now).all();return json(r.results||[]);}
 catch{return json([]);}
}
export async function handleNotifications(request,env,path,user){
 const db=env.roomiematch_db;await ensureTables(db);
 if(path==="/api/notifications"&&request.method==="GET"){
  const rows=await db.prepare("SELECT id,title,body,kind,created_at,read_at FROM rm_notifications WHERE user_id=? ORDER BY id DESC LIMIT 50").bind(user.id).all();
  return json({items:rows.results||[],unread:Number((await db.prepare("SELECT COUNT(*) n FROM rm_notifications WHERE user_id=? AND read_at IS NULL").bind(user.id).first())?.n||0)});
 }
 const m=path.match(/^\/api\/notifications\/(\d+)\/read$/);
 if(m&&request.method==="POST"){const r=await db.prepare("UPDATE rm_notifications SET read_at=? WHERE id=? AND user_id=?").bind(Date.now(),Number(m[1]),user.id).run();return json({ok:true,changes:r.meta?.changes||0});}
 return json({error:"Not found."},404);
}
export async function handleAdmin(request,env,path,user){
 const db=env.roomiematch_db,actor=String(user.email||"").toLowerCase(),admins=adminSet(env);
 if(!admins.has(actor))return json({error:"Admins only."},403);
 if(!path.startsWith("/api/admin/"))return json({error:"Not found."},404);
 try{
  await ensureTables(db);
  await db.prepare("DELETE FROM admin_audit WHERE created_at < ?").bind(Date.now()-180*86400000).run();
  if(path==="/api/admin/overview"&&request.method==="GET"){
   const exclude=" AND json_extract(data_json,'$.deleted') IS NOT 1"+(admins.size?" AND lower(email) NOT IN ("+[...admins].map(()=>"?").join(",")+")":""),bind=[...admins];
   const [u,v,p,s,r,m,q,allReq,allMsg]=await Promise.all([
    db.prepare("SELECT COUNT(*) n FROM users WHERE 1=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE json_extract(data_json,'$.verified')=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE json_extract(data_json,'$.done')=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE json_extract(data_json,'$.suspended')=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT status,COUNT(*) n FROM requests GROUP BY status").all(),
    db.prepare("SELECT COUNT(*) n FROM messages").first(),
    db.prepare("SELECT COUNT(*) n FROM reports WHERE COALESCE(json_extract(data_json,'$.status'),'open')='open'").first(),
    db.prepare("SELECT COUNT(*) n FROM requests WHERE created_at>=?").bind(Date.now()-30*86400000).first(),
    db.prepare("SELECT COUNT(*) n FROM messages WHERE created_at>=?").bind(Date.now()-30*86400000).first()
   ]);
   const counts=Object.fromEntries((r.results||[]).map(x=>[x.status,Number(x.n)]));
   const cms=await db.prepare("SELECT COUNT(*) n FROM rm_cms_items WHERE active=1").first();
   const notes=await db.prepare("SELECT COUNT(*) n FROM rm_notifications WHERE created_at>=?").bind(Date.now()-30*86400000).first();
   return json({users:Number(u?.n||0),verified:Number(v?.n||0),listings:Number(p?.n||0),suspended:Number(s?.n||0),pendingRequests:counts.pending||0,acceptedRequests:counts.accepted||0,messages:Number(m?.n||0),openReports:Number(q?.n||0),requests30d:Number(allReq?.n||0),messages30d:Number(allMsg?.n||0),activeContent:Number(cms?.n||0),notifications30d:Number(notes?.n||0)});
  }
  if(path==="/api/admin/users"&&request.method==="GET"){
   const exclude=admins.size?" AND lower(email) NOT IN ("+[...admins].map(()=>"?").join(",")+")":"";
   const rows=await db.prepare("SELECT id,email,data_json FROM users WHERE 1=1"+exclude+" ORDER BY id DESC LIMIT 1000").bind(...admins).all();
   return json((rows.results||[]).map(row=>{const p=parseRow(row);return {id:Number(row.id),name:p.name||"",email:row.email,city:p.city||"",phone:maskPhone(p.phone),verified:!!p.verified,joinedAt:p.createdAt||null,listingRole:p.role||"",done:!!p.done,suspended:p.suspended===true,suspensionReason:String(p.suspensionReason||"").slice(0,300),publicListing:p.publicListing===true,deleted:p.deleted===true,blocked:Array.isArray(p.blocked)?p.blocked.length:0};}).filter(x=>!x.deleted));
  }
  if(path==="/api/admin/reports"&&request.method==="GET"){
   const [rows,users]=await Promise.all([db.prepare("SELECT id,data_json FROM reports ORDER BY id DESC LIMIT 1000").all(),db.prepare("SELECT id,data_json FROM users").all()]);
   const names=new Map((users.results||[]).map(u=>{const p=parseRow(u);return [Number(u.id),p.deleted?"Deleted user":p.name||"Deleted user"];}));
   return json((rows.results||[]).map(row=>{const p=parseRow(row);return {...p,id:Number(row.id),status:p.status||"open",reporter:names.get(Number(p.by))||"Deleted user",targetName:names.get(Number(p.target))||"Deleted user"};}));
  }
  if(path==="/api/admin/audit"&&request.method==="GET"){
   const rows=await db.prepare("SELECT id,actor_email,action,target_type,target_id,detail,created_at FROM admin_audit ORDER BY id DESC LIMIT 500").all();return json(rows.results||[]);
  }
  if(path==="/api/admin/analytics"&&request.method==="GET"){
   const url=new URL(request.url),to=Math.min(Number(url.searchParams.get("to"))||Date.now(),Date.now()),from=Math.max(0,Number(url.searchParams.get("from"))||to-30*86400000);
   const [req,msg,rep,fb]=await Promise.all([
    db.prepare("SELECT status,COUNT(*) n FROM requests WHERE created_at BETWEEN ? AND ? GROUP BY status").bind(from,to).all(),
    db.prepare("SELECT COUNT(*) n FROM messages WHERE created_at BETWEEN ? AND ?").bind(from,to).first(),
    db.prepare("SELECT COUNT(*) n FROM reports WHERE CAST(json_extract(data_json,'$.at') AS INTEGER) BETWEEN ? AND ?").bind(from,to).first(),
    db.prepare("SELECT COUNT(*) n FROM feedback WHERE created_at BETWEEN ? AND ?").bind(from,to).first()
   ]);
   return json({from,to,requests:Object.fromEntries((req.results||[]).map(x=>[x.status,Number(x.n)])),messages:Number(msg?.n||0),reports:Number(rep?.n||0),feedback:Number(fb?.n||0)});
  }
  if(path==="/api/admin/export"&&request.method==="GET")return await handleExport(request,db);
  if(path==="/api/admin/cms"&&request.method==="GET"){const r=await db.prepare("SELECT * FROM rm_cms_items ORDER BY id DESC LIMIT 200").all();return json(r.results||[]);}
  if(path==="/api/admin/cms"&&request.method==="POST"){
   let b={};try{b=await request.json()}catch{return json({error:"Invalid request body."},400)}
   const kind=["banner","featured","announcement","offer"].includes(b.kind)?b.kind:"announcement",title=String(b.title||"").trim().slice(0,120),body=String(b.body||"").trim().slice(0,1200);
   if(!title||!body)return json({error:"A title and message are required."},400);
   const image=safeUrl(b.image_url),cta=safeUrl(b.cta_url),active=b.active===true?1:0,starts=Number(b.starts_at)||null,ends=Number(b.ends_at)||null,now=Date.now();
   if(starts&&ends&&ends<=starts)return json({error:"End time must be after start time."},400);
   let id=Number(b.id)||0;
   if(id){const old=await db.prepare("SELECT id FROM rm_cms_items WHERE id=?").bind(id).first();if(!old)return json({error:"Content item not found."},404);await db.prepare("UPDATE rm_cms_items SET kind=?,title=?,body=?,image_url=?,cta_label=?,cta_url=?,active=?,starts_at=?,ends_at=?,updated_at=? WHERE id=?").bind(kind,title,body,image,String(b.cta_label||"").slice(0,60),cta,active,starts,ends,now,id).run();}
   else{const result=await db.prepare("INSERT INTO rm_cms_items(kind,title,body,image_url,cta_label,cta_url,active,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(kind,title,body,image,String(b.cta_label||"").slice(0,60),cta,active,starts,ends,now,now).run();id=Number(result.meta?.last_row_id||0);}
   await audit(db,actor,id?"cms_update":"cms_create","cms",id,title);return json({ok:true,id});
  }
  const cmsDelete=path.match(/^\/api\/admin\/cms\/(\d+)$/);
  if(cmsDelete&&request.method==="DELETE"){const id=Number(cmsDelete[1]);await db.prepare("DELETE FROM rm_cms_items WHERE id=?").bind(id).run();await audit(db,actor,"cms_delete","cms",id);return json({ok:true,id});}
  if(path==="/api/admin/notifications"&&request.method==="POST"){
   let b={};try{b=await request.json()}catch{return json({error:"Invalid request body."},400)}
   const title=String(b.title||"").trim().slice(0,120),body=String(b.body||"").trim().slice(0,1000),kind=["announcement","offer","update"].includes(b.kind)?b.kind:"announcement";
   if(!title||!body)return json({error:"A title and message are required."},400);
   let recipients=[];
   if(b.target==="all"){const r=await db.prepare("SELECT id FROM users WHERE json_extract(data_json,'$.deleted') IS NOT 1 AND json_extract(data_json,'$.suspended') IS NOT 1").all();recipients=(r.results||[]).map(x=>Number(x.id));}
   else if(Array.isArray(b.user_ids))recipients=[...new Set(b.user_ids.map(Number).filter(x=>Number.isInteger(x)&&x>0))].slice(0,500);
   if(!recipients.length)return json({error:"No eligible recipients selected."},400);
   const now=Date.now();for(let i=0;i<recipients.length;i+=50){const batch=recipients.slice(i,i+50).map(id=>db.prepare("INSERT INTO rm_notifications(user_id,title,body,kind,created_at,created_by) VALUES(?,?,?,?,?,?)").bind(id,title,body,kind,now,actor));await db.batch(batch);}
   await audit(db,actor,"notification_send","notification",null,kind+" to "+recipients.length+" users");
   const stub=env.ROOM_HUB.get(env.ROOM_HUB.idFromName("roomiematch-global"));for(const id of recipients){try{await stub.fetch("https://hub.internal/event",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({uid:id,event:{type:"admin_announcement",title,body,kind,at:now}})});}catch{}}
   return json({ok:true,recipients:recipients.length});
  }
  if(path==="/api/admin/reports"&&request.method==="POST"){
   let b={};try{b=await request.json()}catch{return json({error:"Invalid request body."},400)}
   if(!["open","resolved","dismissed"].includes(b.status))return json({error:"Choose open, resolved or dismissed."},400);
   const id=Number(b.id),row=await db.prepare("SELECT data_json FROM reports WHERE id=?").bind(id).first();if(!row)return json({error:"Report not found."},404);
   const data=parseRow(row);data.status=b.status;data.resolution=String(b.resolution||"").trim().slice(0,500);data.reviewedAt=Date.now();data.reviewedBy=actor;
   await db.prepare("UPDATE reports SET data_json=? WHERE id=?").bind(JSON.stringify(data),id).run();await audit(db,actor,"report_"+b.status,"report",id,data.resolution);return json({ok:true,id,status:data.status});
  }
  const reportMatch=path.match(/^\/api\/admin\/reports\/(\d+)$/);
  if(reportMatch&&request.method==="POST"){
   let body={};try{body=await request.json()}catch{return json({error:"Invalid request body."},400)}
   if(!["open","resolved","dismissed"].includes(body.status))return json({error:"Choose open, resolved or dismissed."},400);
   const id=Number(reportMatch[1]),row=await db.prepare("SELECT data_json FROM reports WHERE id=?").bind(id).first();if(!row)return json({error:"Report not found."},404);
   const data=parseRow(row);data.status=body.status;data.resolution=String(body.resolution||"").trim().slice(0,500);data.reviewedAt=Date.now();data.reviewedBy=actor;
   await db.prepare("UPDATE reports SET data_json=? WHERE id=?").bind(JSON.stringify(data),id).run();await audit(db,actor,"report_"+body.status,"report",id,data.resolution);return json({ok:true,id,status:data.status});
  }
  const userMatch=path.match(/^\/api\/admin\/users\/(\d+)\/(suspend|restore|hide-listing|show-listing)$/);
  if(userMatch&&request.method==="POST"){
   const id=Number(userMatch[1]),action=userMatch[2],row=await db.prepare("SELECT id,email,data_json FROM users WHERE id=?").bind(id).first();
   if(!row||admins.has(String(row.email||"").toLowerCase()))return json({error:"Member account not found."},404);
   const p=parseRow(row);if(p.deleted)return json({error:"This account has been deleted."},410);
   if(action==="suspend"){let body={};try{body=await request.json()}catch{}p.suspended=true;p.suspensionReason=String(body.reason||"Policy review").trim().slice(0,300);p.suspendedAt=Date.now();p.suspendedBy=actor;}
   else if(action==="restore"){delete p.suspended;delete p.suspensionReason;delete p.suspendedAt;delete p.suspendedBy;}
   else if(action==="hide-listing"){p.publicListing=false;}
   else{if(p.termsVersion!=="2026-12-21")return json({error:"The member must accept the current Terms before their listing can be published."},409);p.publicListing=true;}
   const bump=action==="suspend"||action==="restore";await db.prepare("UPDATE users SET data_json=?"+(bump?",token_version=COALESCE(token_version,0)+1":"")+" WHERE id=?").bind(JSON.stringify(p),id).run();
   await audit(db,actor,action,"user",id,action==="suspend"?p.suspensionReason:"");return json({ok:true,id,suspended:p.suspended===true,publicListing:p.publicListing===true});
  }
  const deleteMatch=path.match(/^\/api\/admin\/users\/(\d+)$/);
  if(deleteMatch&&request.method==="DELETE"){
   const id=Number(deleteMatch[1]),row=await db.prepare("SELECT id,email,data_json FROM users WHERE id=?").bind(id).first();
   if(!row||admins.has(String(row.email||"").toLowerCase()))return json({error:"Member account not found."},404);
   const p=parseRow(row);if(p.deleted)return json({ok:true,id});
   const minimal={name:"Deleted account",deleted:true,deletedAt:Date.now(),publicListing:false};
   await db.batch([db.prepare("DELETE FROM messages WHERE from_user=? OR to_user=?").bind(id,id),db.prepare("DELETE FROM requests WHERE from_user=? OR to_user=?").bind(id,id),db.prepare("DELETE FROM feedback WHERE by_user=? OR target_user=?").bind(id,id),db.prepare("DELETE FROM rm_notifications WHERE user_id=?").bind(id),db.prepare("UPDATE users SET email=?,pass_hash='',token_version=COALESCE(token_version,0)+1,data_json=? WHERE id=?").bind("deleted+"+id+"@deleted.invalid",JSON.stringify(minimal),id)]);
   await audit(db,actor,"delete","user",id,"Member personal data erased; moderation reports retained.");return json({ok:true,id});
  }
  if(path==="/api/admin/retrain"&&request.method==="POST")return json({error:"Use the existing AI retraining route through the Worker."},501);
  return json({error:"Not found."},404);
 }catch(error){console.error("Admin operation failed",error?.message||error);return json({error:"Unable to complete the admin operation."},500);}
}
