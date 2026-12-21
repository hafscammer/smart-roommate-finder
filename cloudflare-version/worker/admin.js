const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});
const adminSet=env=>new Set(String(env?.ADMIN_EMAILS||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean));
const maskPhone=value=>{const n=String(value||"");return n.length>8?n.slice(0,6)+"•".repeat(Math.max(3,n.length-8))+n.slice(-2):n?"••••":"";};
let auditReady=false;
async function ensureAudit(db){
 if(auditReady)return;
 await db.prepare("CREATE TABLE IF NOT EXISTS admin_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, actor_email TEXT NOT NULL, action TEXT NOT NULL, target_type TEXT NOT NULL, target_id INTEGER, detail TEXT, created_at INTEGER NOT NULL)").run();
 await db.prepare("DELETE FROM admin_audit WHERE created_at < ?").bind(Date.now()-180*86400000).run();
 auditReady=true;
}
async function audit(db,actor,action,type,id,detail=""){
 await ensureAudit(db);
 await db.prepare("DELETE FROM admin_audit WHERE created_at < ?").bind(Date.now()-180*86400000).run();
 await db.prepare("INSERT INTO admin_audit(actor_email,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?)").bind(actor,action,type,id,String(detail).slice(0,500),Date.now()).run();
}
export async function handleAdmin(request,env,path,user){
 const db=env.roomiematch_db,actor=String(user.email||"").toLowerCase(),admins=adminSet(env);
 if(!admins.has(actor))return json({error:"Admins only."},403);
 if(!path.startsWith("/api/admin/"))return json({error:"Not found."},404);
 try{
  await ensureAudit(db);
  await db.prepare("DELETE FROM reports WHERE CAST(json_extract(data_json,'$.at') AS INTEGER) < ?").bind(Date.now()-180*86400000).run();
  if(path==="/api/admin/overview"&&request.method==="GET"){
   const exclude=" AND json_extract(data_json,'$.deleted') IS NOT 1"+(admins.size?" AND lower(email) NOT IN ("+[...admins].map(()=>"?").join(",")+")":""),bind=[...admins];
   const [u,v,p,s,r,m,q]=await Promise.all([
    db.prepare("SELECT COUNT(*) n FROM users WHERE 1=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE json_extract(data_json,'$.verified')=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE json_extract(data_json,'$.done')=1 AND json_extract(data_json,'$.deleted') IS NOT 1"+exclude).bind(...bind).first(),
    db.prepare("SELECT COUNT(*) n FROM users WHERE json_extract(data_json,'$.suspended')=1"+exclude).bind(...bind).first(),
    db.prepare("SELECT status,COUNT(*) n FROM requests GROUP BY status").all(),
    db.prepare("SELECT COUNT(*) n FROM messages").first(),
    db.prepare("SELECT COUNT(*) n FROM reports WHERE COALESCE(json_extract(data_json,'$.status'),'open')='open'").first()
   ]);
   const counts=Object.fromEntries((r.results||[]).map(x=>[x.status,Number(x.n)]));
   return json({users:Number(u?.n||0),verified:Number(v?.n||0),listings:Number(p?.n||0),suspended:Number(s?.n||0),pendingRequests:counts.pending||0,acceptedRequests:counts.accepted||0,messages:Number(m?.n||0),openReports:Number(q?.n||0)});
  }
  if(path==="/api/admin/users"&&request.method==="GET"){
   const exclude=admins.size?" AND lower(email) NOT IN ("+[...admins].map(()=>"?").join(",")+")":"";
   const rows=await db.prepare("SELECT id,email,data_json FROM users WHERE 1=1"+exclude+" ORDER BY id DESC LIMIT 500").bind(...admins).all();
   return json((rows.results||[]).map(row=>{const p=JSON.parse(row.data_json||"{}");return {id:Number(row.id),name:p.name||"",email:row.email,city:p.city||"",phone:maskPhone(p.phone),verified:!!p.verified,joinedAt:p.createdAt||null,listingRole:p.role||"",done:!!p.done,suspended:p.suspended===true,suspensionReason:String(p.suspensionReason||"").slice(0,300),publicListing:p.publicListing===true,deleted:p.deleted===true};}).filter(x=>!x.deleted));
  }
  if(path==="/api/admin/reports"&&request.method==="GET"){
   const [rows,users]=await Promise.all([db.prepare("SELECT id,data_json FROM reports ORDER BY id DESC LIMIT 500").all(),db.prepare("SELECT id,data_json FROM users").all()]);
   const names=new Map((users.results||[]).map(u=>{const p=JSON.parse(u.data_json||"{}");return [Number(u.id),p.deleted?"Deleted user":p.name||"Deleted user"];}));
   return json((rows.results||[]).map(row=>{const p=JSON.parse(row.data_json||"{}");return {...p,id:Number(row.id),status:p.status||"open",reporter:names.get(Number(p.by))||"Deleted user",targetName:names.get(Number(p.target))||"Deleted user"};}));
  }
  if(path==="/api/admin/audit"&&request.method==="GET"){
   await ensureAudit(db);
   const rows=await db.prepare("SELECT id,actor_email,action,target_type,target_id,detail,created_at FROM admin_audit ORDER BY id DESC LIMIT 100").all();
   return json(rows.results||[]);
  }
  const reportMatch=path.match(/^\/api\/admin\/reports\/(\d+)$/);
  if(reportMatch&&request.method==="POST"){
   let body={};try{body=await request.json();}catch{return json({error:"Invalid request body."},400);}
   if(!["open","resolved","dismissed"].includes(body.status))return json({error:"Choose open, resolved or dismissed."},400);
   const id=Number(reportMatch[1]),row=await db.prepare("SELECT data_json FROM reports WHERE id=?").bind(id).first();
   if(!row)return json({error:"Report not found."},404);
   const data=JSON.parse(row.data_json||"{}");data.status=body.status;data.resolution=String(body.resolution||"").trim().slice(0,500);data.reviewedAt=Date.now();data.reviewedBy=actor;
   await db.prepare("UPDATE reports SET data_json=? WHERE id=?").bind(JSON.stringify(data),id).run();
   await audit(db,actor,"report_"+body.status,"report",id,data.resolution);
   return json({ok:true,id,status:data.status});
  }
  const userMatch=path.match(/^\/api\/admin\/users\/(\d+)\/(suspend|restore|hide-listing|show-listing)$/);
  if(userMatch&&request.method==="POST"){
   const id=Number(userMatch[1]),action=userMatch[2],row=await db.prepare("SELECT id,email,data_json FROM users WHERE id=?").bind(id).first();
   if(!row||admins.has(String(row.email||"").toLowerCase()))return json({error:"Member account not found."},404);
   const p=JSON.parse(row.data_json||"{}");
   if(p.deleted)return json({error:"This account has been deleted."},410);
   if(action==="suspend"){
    let body={};try{body=await request.json();}catch{}
    p.suspended=true;p.suspensionReason=String(body.reason||"Policy review").trim().slice(0,300);p.suspendedAt=Date.now();p.suspendedBy=actor;
   }else if(action==="restore"){delete p.suspended;delete p.suspensionReason;delete p.suspendedAt;delete p.suspendedBy;}
   else if(action==="hide-listing"){p.publicListing=false;}
   else{if(p.termsVersion!=="2026-12-21")return json({error:"The member must accept the current Terms before their listing can be published."},409);p.publicListing=true;}
   if(action==="suspend"||action==="restore")await db.prepare("UPDATE users SET data_json=?,token_version=COALESCE(token_version,0)+1 WHERE id=?").bind(JSON.stringify(p),id).run();else await db.prepare("UPDATE users SET data_json=? WHERE id=?").bind(JSON.stringify(p),id).run();
   await audit(db,actor,action,"user",id,action==="suspend"?p.suspensionReason:"");
   return json({ok:true,id,suspended:p.suspended===true,publicListing:p.publicListing===true});
  }
  const deleteMatch=path.match(/^\/api\/admin\/users\/(\d+)$/);
  if(deleteMatch&&request.method==="DELETE"){
   const id=Number(deleteMatch[1]),row=await db.prepare("SELECT id,email,data_json FROM users WHERE id=?").bind(id).first();
   if(!row||admins.has(String(row.email||"").toLowerCase()))return json({error:"Member account not found."},404);
   const p=JSON.parse(row.data_json||"{}");if(p.deleted)return json({ok:true,id});
   const minimal={name:"Deleted account",deleted:true,deletedAt:Date.now(),publicListing:false};
   await db.batch([
    db.prepare("DELETE FROM messages WHERE from_user=? OR to_user=?").bind(id,id),
    db.prepare("DELETE FROM requests WHERE from_user=? OR to_user=?").bind(id,id),
    db.prepare("DELETE FROM feedback WHERE by_user=? OR target_user=?").bind(id,id),
    db.prepare("UPDATE users SET email=?,pass_hash='',token_version=COALESCE(token_version,0)+1,data_json=? WHERE id=?").bind("deleted+"+id+"@deleted.invalid",JSON.stringify(minimal),id)
   ]);
   await audit(db,actor,"delete","user",id,"Account personal data erased; moderation reports retained with deleted-user references.");
   return json({ok:true,id});
  }
  if(path==="/api/admin/retrain"&&request.method==="POST")return json({error:"Use the existing AI retraining route through the Worker."},501);
  return json({error:"Not found."},404);
 }catch(error){console.error("Admin operation failed",error?.message||error);return json({error:"Unable to complete the admin operation."},500);}
}
