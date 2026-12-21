const r = require("express").Router(), auth = require("../middleware/auth"), cfg = require("../config"), { db } = require("../db"), retrain = require("../services/retrain");
r.use(auth);
r.use((req, res, next) => { const u = db.users.find(x => x.id === req.uid); if (!u || !cfg.adminEmails.includes(String(u.email || "").toLowerCase())) return res.status(403).json({ error: "Admins only." }); next(); });
r.get("/overview", (req, res) => {
  const users = db.users || [], requests = db.requests || [], messages = db.messages || [], reports = db.reports || [];
  res.json({ users: users.length, verified: users.filter(u => !!u.verified).length, listings: users.filter(u => u.done && u.role === "host").length, pendingRequests: requests.filter(q => q.status === "pending").length, acceptedRequests: requests.filter(q => q.status === "accepted").length, messages: messages.length, openReports: reports.length });
});
r.get("/users", (req, res) => res.json(db.users.map(u => ({ id:u.id, name:u.name, email:u.email, city:u.city, verified:!!u.verified, joinedAt:u.createdAt || null, listingRole:u.role, done:!!u.done })).sort((a,b)=>b.id-a.id).slice(0,200)));
r.get("/reports", (req, res) => res.json((db.reports || []).slice().sort((a,b)=>b.at-a.at).map(x => ({...x, reporter:db.users.find(u=>u.id===x.by)?.name || "Deleted user", targetName:db.users.find(u=>u.id===x.target)?.name || "Deleted user"}))));
r.post("/retrain", async (req, res) => { try { res.status(202).json(await retrain.trigger()); } catch (e) { res.status(502).json({ error: e.message }); } });
module.exports = r;
