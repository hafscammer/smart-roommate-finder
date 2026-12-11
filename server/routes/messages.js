const cfg = require("../config"), r = require("express").Router(), { db, save, id, pub, connected } = require("../db"), auth = require("../middleware/auth"), ai = require("../services/ai"), rt = require("../services/realtime");
r.use(auth);
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const visible = (m, me) => (m.from === me || m.to === me) && m.at <= Date.now();
const user = i => db.users.find(u => u.id === i);
const CANNED = ["Hi! Great to hear from you. When are you hoping to move in?", "Sounds good. Are you free for a quick call this week?", "Thanks for reaching out. Tell me a bit more about your routine."];

r.get("/", (req, res) => { // conversations with accepted connections
  const me = req.uid, ms = db.messages.filter(m => visible(m, me));
  const ids = [...new Set(db.requests.filter(q => q.status === "accepted" && (q.from === me || q.to === me)).map(q => (q.from === me ? q.to : q.from)))];
  res.json(ids.map(i => {
    const t = ms.filter(m => m.from === i || m.to === i), last = t[t.length - 1] || null;
    return { user: pub(user(i)), last, unread: t.filter(m => m.to === me && !m.read).length };
  }).sort((a, b) => (b.last ? b.last.at : 0) - (a.last ? a.last.at : 0)));
});
r.get("/unread", (req, res) => res.json({ n: db.messages.filter(m => visible(m, req.uid) && m.to === req.uid && !m.read).length }));

// Smart replies: classify the last incoming message and propose answers filled from your profile
r.post("/suggest", wrap(async (req, res) => res.json(await ai.suggest(String(req.body.text || "").slice(0, 500), pub(user(req.uid))))));

r.get("/:uid", (req, res) => {
  const me = req.uid, o = +req.params.uid;
  if (!connected(me, o)) return res.status(403).json({ error: "Connect with this person first." });
  const t = db.messages.filter(m => visible(m, me) && (m.from === o || m.to === o)), fresh = t.filter(m => m.to === me && !m.read);
  fresh.forEach(m => { m.read = true; }); save();
  if (fresh.length) rt.send(o, { type: "read", by: me }); // read receipt
  res.json(t);
});

// Edit and delete are restricted to the sender and to an accepted conversation.
r.put("/:uid/:mid", auth.verified, wrap(async (req, res) => {
  const me = req.uid, other = +req.params.uid, mid = +req.params.mid;
  if (!connected(me, other)) return res.status(403).json({ error: "Connect with this person first." });
  const m = db.messages.find(x => x.id === mid && x.from === me && x.to === other);
  if (!m || m.deleted) return res.status(404).json({ error: "Message not found or no longer editable." });
  const text = String(req.body.text || "").trim().slice(0, 1000);
  if (!text) return res.status(400).json({ error: "A message cannot be empty." });
  const mod = await ai.moderate(text);
  if (mod.action === "block") return res.status(400).json({ error: mod.reason });
  m.text = text; m.edited = true; m.editedAt = Date.now(); save();
  const event = { type: "message_updated", message: m };
  rt.send(me, event); rt.send(other, event);
  res.json({ ...m, warning: mod.action === "warn" ? mod.reason : undefined });
}));
r.delete("/:uid/:mid", auth.verified, (req, res) => {
  const me = req.uid, other = +req.params.uid, mid = +req.params.mid;
  if (!connected(me, other)) return res.status(403).json({ error: "Connect with this person first." });
  const m = db.messages.find(x => x.id === mid && x.from === me && x.to === other);
  if (!m || m.deleted) return res.status(404).json({ error: "Message not found or already deleted." });
  m.text = "This message was deleted"; m.deleted = true; m.deletedAt = Date.now(); delete m.edited;
  save(); const event = { type: "message_deleted", message: m };
  rt.send(me, event); rt.send(other, event);
  res.json({ ok: true, id: m.id });
});

r.post("/:uid", auth.verified, wrap(async (req, res) => {
  const me = req.uid, o = +req.params.uid, text = String(req.body.text || "").trim().slice(0, 1000);
  if (!connected(me, o)) return res.status(403).json({ error: "Connect with this person first." });
  if (!text) return res.status(400).json({ error: "Write a message first." });
  const mod = await ai.moderate(text); if (mod.action === "block") return res.status(400).json({ error: mod.reason });
  const m = { id: id(), from: me, to: o, text, at: Date.now() }; db.messages.push(m);
  rt.send(o, { type: "message", message: m, from: pub(user(me)) });
  if (o < 100 && cfg.demoAutoReply) { // opt-in (DEMO_AUTOREPLY=1): a demo user answers with the smart-reply model, shown typing first
    const demo = user(o), s = await ai.suggest(text, pub(demo)), delay = 2200 + Math.random() * 1800;
    const reply = { id: id(), from: o, to: me, text: (s.suggestions && s.suggestions[0]) || CANNED[Math.floor(Math.random() * CANNED.length)], at: Date.now() + delay };
    db.messages.push(reply);
    setTimeout(() => rt.send(me, { type: "typing", from: o }), 900).unref();
    setTimeout(() => rt.send(me, { type: "message", message: reply, from: pub(demo) }), delay).unref();
  }
  save(); res.status(201).json({ ...m, warning: mod.action === "warn" ? mod.reason : undefined });
}));
module.exports = r;
