// Data store: an in-memory working set persisted either to a JSON file (default) or to MongoDB (set MONGO_URL).
const fs = require("fs");
const cfg = require("./config");
const file = cfg.dbFile;
const db = { users: [], requests: [], messages: [], reports: [], nextId: 1 };
let adapter = null;

// Remove only accounts created in the reserved demo.test namespace, plus their dependent activity.
// This also cleans existing JSON/Mongo databases when the application starts after upgrading.
function removeDemoAccounts() {
  const removed = new Set(db.users.filter(u => /@demo\.test$/i.test(String(u.email || ""))).map(u => Number(u.id)));
  if (!removed.size) return;
  db.users = db.users.filter(u => !removed.has(Number(u.id)));
  db.requests = (db.requests || []).filter(q => !removed.has(Number(q.from)) && !removed.has(Number(q.to)));
  db.messages = (db.messages || []).filter(m => !removed.has(Number(m.from)) && !removed.has(Number(m.to)));
  db.reports = (db.reports || []).filter(r => !removed.has(Number(r.by)) && !removed.has(Number(r.target)));
  const maxId = [...db.users, ...db.requests, ...db.messages, ...db.reports].reduce((max, row) => Math.max(max, Number(row.id) || 0), 0);
  db.nextId = Math.max(Number(db.nextId) || 1, maxId + 1);
  db.users.forEach(u => {
    u.saved = (u.saved || []).filter(id => !removed.has(Number(id)));
    u.blocked = (u.blocked || []).filter(id => !removed.has(Number(id)));
  });
  console.log(`[db] removed ${removed.size} legacy demo account(s) and related activity`);
}

function migrate() { // bring older real-user data files up to date
  db.messages = db.messages || []; db.reports = db.reports || []; db.requests = db.requests || [];
  db.users.forEach(u => {
    u.saved = u.saved || []; u.blocked = u.blocked || []; u.movein = u.movein || ""; u.stay = u.stay || "6";
    if (u.done == null) u.done = 0;
    u.profession = u.profession || ""; u.area = u.area || ""; u.anchor = u.anchor || "";
    u.country = u.country || (/(london)/i.test(u.city || "") ? "GB" : /(toronto)/i.test(u.city || "") ? "CA" : "PK");
    u.photo = u.photo || ""; u.gender = u.gender || ""; u.tv = u.tv || 0; if (u.verified == null) u.verified = 1;
  });
}

if (!cfg.mongoUrl) {
  if (fs.existsSync(file)) Object.assign(db, JSON.parse(fs.readFileSync(file, "utf8")));
  removeDemoAccounts();
  migrate();
}
async function init() {
  if (!cfg.mongoUrl) return save();
  adapter = await require("./store/mongo")(cfg.mongoUrl, cfg.mongoDb);
  await adapter.load(db); removeDemoAccounts(); migrate(); await adapter.flush(db);
  console.log("[db] connected to MongoDB:", cfg.mongoDb);
}
const save = () => { if (adapter) adapter.save(db); else fs.writeFileSync(file, JSON.stringify(db, null, 2)); };
const close = async () => { if (adapter) await adapter.close(db); };
const id = () => db.nextId++;
const pub = ({ passHash, fails, lockUntil, email, saved, blocked, verifyHash, verifyExp, resetHash, resetExp, tv, taste, swipes, ...p }) => p;
const self = u => ({ ...pub(u), email: u.email, saved: u.saved, blocked: u.blocked, taste_n: u.taste ? u.taste.n : 0 });
const live = q => (q.status === "pending" && Date.now() - q.at > cfg.requestTtlMs ? "expired" : q.status);
const pair = (q, a, b) => (q.from === a && q.to === b) || (q.from === b && q.to === a);
const connected = (a, b) => db.requests.some(q => q.status === "accepted" && pair(q, a, b));
module.exports = { db, init, save, close, id, pub, self, live, pair, connected };
