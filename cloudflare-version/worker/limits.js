const enc=new TextEncoder();
const hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
let ready=false,lastCleanup=0;
export async function allowRequest(db,request,scope,max,windowMs){
 if(!ready){await db.prepare("CREATE TABLE IF NOT EXISTS request_limits (bucket TEXT PRIMARY KEY,count INTEGER NOT NULL,reset_at INTEGER NOT NULL)").run();ready=true;}
 const ip=request.headers.get("cf-connecting-ip")||"unknown",digest=await crypto.subtle.digest("SHA-256",enc.encode(ip+":"+scope)),bucket=hex(digest),now=Date.now();if(now-lastCleanup>3600000){await db.prepare("DELETE FROM request_limits WHERE reset_at < ?").bind(now).run();lastCleanup=now;}
 const row=await db.prepare("SELECT count,reset_at FROM request_limits WHERE bucket=?").bind(bucket).first();
 if(!row||Number(row.reset_at)<=now){await db.prepare("INSERT INTO request_limits(bucket,count,reset_at) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=1,reset_at=excluded.reset_at").bind(bucket,now+windowMs).run();return true;}
 if(Number(row.count)>=max)return false;
 await db.prepare("UPDATE request_limits SET count=count+1 WHERE bucket=?").bind(bucket).run();return true;
}
