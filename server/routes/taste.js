// Taste Lab: personal preference learning and explicit interests. Each account owns its own data.
const r = require("express").Router(), { db, save, pub } = require("../db"), auth = require("../middleware/auth"), ai = require("../services/ai");
r.use(auth);
const user = req => db.users.find(u => u.id === req.uid);
const wrap = fn => async (req, res, next) => { try { await fn(req, res, next); } catch (e) { res.status(503).json({ error: "Taste Lab needs the AI service. Start it with: python ai-service/app.py" }); } };
const acc = t => (t && t.n ? +(t.hit / t.n).toFixed(3) : 0);
const cleanInterests = value => [...new Set((Array.isArray(value) ? value : []).map(x => String(x).trim().replace(/\\s+/g," ").slice(0,32)).filter(x => x.length >= 2))].slice(0,12);
r.get("/interests", (req,res) => res.json({ interests: cleanInterests(user(req).interests || []) }));
r.put("/interests", (req,res) => { const u=user(req); if (!Array.isArray(req.body?.interests)) return res.status(400).json({error:"Interests must be a list."}); u.interests=cleanInterests(req.body.interests); save(); res.json({interests:u.interests}); });
r.get("/state", wrap(async (req, res) => {
  const t = user(req).taste, explain = t && t.n ? (await ai.tasteExplain(t)).explain : [];
  res.json({ n: t ? t.n : 0, accuracy: acc(t), explain, active: !!(t && t.n >= 6) });
}));
r.post("/next", wrap(async (req, res) => res.json(await ai.tasteNext(pub(user(req)), user(req).taste, ["active", "thompson", "random"].includes(req.body.mode) ? req.body.mode : "active"))));
r.post("/answer", wrap(async (req, res) => {
  const u = user(req), ex = req.body.example, a = req.body.answer ? 1 : 0;
  if (!ex || typeof ex !== "object" || !(+ex.id < 0)) return res.status(400).json({ error: "Answer one of the example profiles you were shown." });
  const out = await ai.tasteUpdate(pub(u), ex, a, u.taste);
  u.taste = out.taste; u.swipes = [...(u.swipes || []), { ex, a, at: Date.now() }].slice(-80); save();
  res.json({ agreed: out.agreed, guess: out.guess, accuracy: out.accuracy, n: out.taste.n, explain: out.explain, active: out.taste.n >= 6 });
}));
r.post("/reset", (req, res) => { const u = user(req); u.taste = null; u.swipes = []; save(); res.json({ ok: true }); });
module.exports = r;
