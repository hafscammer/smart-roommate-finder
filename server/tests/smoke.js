// Route-level smoke test. Uses lightweight stand-ins for express, bcryptjs, jsonwebtoken, mongodb and S3 so it runs
// without `npm install`. Start the Python service first to exercise the ML path, or leave it off to test the fallbacks.
//   node server/tests/smoke.js
const Module = require("module"), path = require("path"), os = require("os"), fs = require("fs"), http = require("http");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rm-"));
process.env.DB_FILE = path.join(tmp, "db.json"); process.env.PHOTOS_DIR = path.join(tmp, "photos");
const root = path.join(__dirname, "..") + path.sep, orig = Module._load, sleep = ms => new Promise(r => setTimeout(r, ms));
const s3calls = [], fakeStore = new Map();
function Router() { const h = []; const r = { h, use: (...a) => h.push(["USE", null, a]) }; ["get", "post", "put", "delete"].forEach(m => r[m] = (p, ...f) => h.push([m.toUpperCase(), p, f])); return r; }
class FakeCol { // just enough of the MongoDB driver for store/mongo.js
  constructor(n) { this.n = n; if (!fakeStore.has(n)) fakeStore.set(n, []); this.a = fakeStore.get(n); }
  async createIndex() {} find() { return { toArray: async () => this.a.map(d => ({ _id: d._id || d.id, ...JSON.parse(JSON.stringify(d)) })) }; }
  async findOne(q) { return this.a.find(d => d._id === q._id) || null; }
  async replaceOne(f, doc) { const i = this.a.findIndex(d => (f._id !== undefined ? d._id === f._id : d.id === f.id)); const v = f._id !== undefined ? { ...doc } : JSON.parse(JSON.stringify(doc)); i < 0 ? this.a.push(v) : (this.a[i] = v); }
  async bulkWrite(ops) { for (const o of ops) { if (o.replaceOne) await this.replaceOne(o.replaceOne.filter, o.replaceOne.replacement); else { const i = this.a.findIndex(d => d.id === o.deleteOne.filter.id); if (i >= 0) this.a.splice(i, 1); } } }
}
Module._load = function (n, ...a) {
  if (n === "express") return { Router };
  if (n === "bcryptjs") return { hashSync: s => "h" + s, compareSync: (s, h) => h === "h" + s };
  if (n === "jsonwebtoken") return { sign: p => JSON.stringify(p), verify: t => JSON.parse(t) };
  if (n === "mongodb") return { MongoClient: class { async connect() {} db() { return { collection: x => new FakeCol(x) }; } async close() {} } };
  if (n === "@aws-sdk/client-s3") return { S3Client: class { async send(c) { s3calls.push(c); } }, PutObjectCommand: class { constructor(a) { this.t = "put"; this.a = a; } }, DeleteObjectCommand: class { constructor(a) { this.t = "del"; this.a = a; } } };
  return orig.call(this, n, ...a);
};
// Exercise the one-time cleanup against a temporary legacy database before mounting routes.
fs.writeFileSync(process.env.DB_FILE, JSON.stringify({
  users: [
    { id: 1, email: "legacy@demo.test", name: "Legacy demo account" },
    { id: 2, email: "kept@example.test", name: "Kept user", saved: [1, 3], blocked: [1] },
    { id: 3, email: "other@example.test", name: "Other user", saved: [], blocked: [] }
  ],
  requests: [{ id: 4, from: 1, to: 2 }, { id: 5, from: 2, to: 3 }],
  messages: [{ id: 6, from: 1, to: 2 }, { id: 7, from: 2, to: 3 }],
  reports: [{ id: 8, by: 2, target: 1 }, { id: 9, by: 2, target: 3 }],
  nextId: 10
}));
const store = require(root + "db");
const kept = store.db.users.find(u => u.id === 2);
if (store.db.users.length !== 2 || store.db.users.some(u => /@demo\.test$/i.test(u.email)) ||
    JSON.stringify(kept.saved) !== "[3]" || kept.blocked.length ||
    store.db.requests.length !== 1 || store.db.requests[0].id !== 5 ||
    store.db.messages.length !== 1 || store.db.messages[0].id !== 7 ||
    store.db.reports.length !== 1 || store.db.reports[0].id !== 9) {
  throw new Error("Legacy demo-account cleanup did not preserve only real-user records.");
}
store.db.users = []; store.db.requests = []; store.db.messages = []; store.db.reports = []; store.db.nextId = 1; store.save();

const mount = n => require(root + "routes/" + n), R = { auth: mount("auth"), people: mount("people"), requests: mount("requests"), messages: mount("messages"), admin: mount("admin"), taste: mount("taste") };
const ai = require(root + "services/ai"), rt = require(root + "services/realtime"), cfg = require(root + "config"), photos = require(root + "services/photos");

// Isolated synthetic profiles for route tests; these are test fixtures, never application seed data.
const fixture = (id, name, gender, city, area, type = "room", beds = 1, furn = 0) => ({
  id, name, email: `fixture-${id}@example.test`, gender, age: 22, city, country: "PK",
  min: 30000, max: 80000, sleep: 3, clean: 3, guests: 3, noise: 3, smoke: 0, pets: 0,
  nosmoke: 0, nopets: 0, role: "seeker", type, beds, furn, bio: "Synthetic profile used only by automated tests.",
  w: { sleep: 3, clean: 3, guests: 2, noise: 2 }, profession: "Student", area, anchor: "fsd-uaf",
  done: 1, verified: 1, saved: [], blocked: [], photo: ""
});
store.db.nextId = 6;
store.db.users.push(
  fixture(1, "Test Roommate One", "woman", "Faisalabad", "fsd-madina-town"),
  fixture(2, "Test Roommate Two", "man", "Faisalabad", "fsd-d-ground"),
  fixture(3, "Test Profile Three", "woman", "Faisalabad", "fsd-peoples-colony"),
  fixture(4, "Test Roommate Four", "woman", "Lahore", "lhr-gulberg", "flat", 2, 1),
  fixture(5, "Test Roommate Five", "woman", "Faisalabad", "fsd-samanabad")
);

async function call(name, method, url, { body = {}, token, query = {} } = {}) {
  const r = R[name], req = { headers: token ? { authorization: "Bearer " + token } : {}, body, query, params: {}, ip: "10.0.0.1" };
  const res = { code: 200, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; } }, chain = [];
  for (const [m, p, f] of r.h) {
    if (m === "USE") { chain.push(...f); continue; }
    if (m !== method) continue;
    const keys = [], re = new RegExp("^" + p.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "$"), mm = re.exec(url); if (!mm) continue;
    keys.forEach((k, i) => (req.params[k] = mm[i + 1]));
    const all = [...chain, ...f], pend = []; let i = 0;
    const next = e => { if (e) { res.code = 500; res.body = { error: String(e) }; return; } const fn = all[i++]; if (fn) pend.push(fn(req, res, next)); };
    next(); await Promise.all(pend); return res;
  }
  throw new Error("no route " + method + " " + url);
}
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log("ok   -", name); } catch (e) { failed++; console.log("FAIL -", name, "\n      ", e.message); } };
const ok = (c, m) => { if (!c) throw new Error(m || "assertion failed"); };
const eq = (a, b, m) => ok(a === b, `${m || ""} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

(async () => {
  const st = await ai.status(); console.log("AI engine:", st.engine, "-", st.label, "\n");
  let tk, me, verifyToken;
  await t("sign up creates an unverified account and a verification link", async () => {
    let r = await call("auth", "POST", "/signup", { body: { name: "Test User", gender: "woman", email: "t@x.com", password: "Passw0rd1" } });
    eq(r.code, 201); eq(r.body.user.verified, 0); ok(r.body.devLink && r.body.devLink.includes("#verify/")); tk = r.body.token; me = r.body.user; verifyToken = r.body.devLink.split("#verify/")[1];
    eq((await call("auth", "POST", "/signup", { body: { name: "Dup", gender: "woman", email: "t@x.com", password: "Passw0rd1" } })).code, 409);
    eq((await call("auth", "POST", "/signup", { body: { name: "Weak", email: "w@x.com", password: "short" } })).code, 400);
    store.db.requests.push(
      { id: store.id(), from: 5, to: me.id, status: "pending", at: Date.now() },
      { id: store.id(), from: 4, to: me.id, status: "pending", at: Date.now() + 1 }
    );
    store.save();
  });
  await t("unverified users cannot send requests or messages; verifying unlocks them", async () => {
    eq((await call("requests", "POST", "/", { token: tk, body: { to: 1 } })).code, 403);
    eq((await call("auth", "POST", "/verify", { body: { token: "bogus" } })).code, 400);
    eq((await call("auth", "POST", "/verify", { body: { token: verifyToken } })).code, 200);
    eq((await call("auth", "GET", "/me", { token: tk })).body.verified, 1);
    eq((await call("auth", "POST", "/verify", { body: { token: verifyToken } })).code, 400, "token is single use");
  });
  await t("password reset: no account enumeration, weak password rejected, old sessions invalidated", async () => {
    const u = await call("auth", "POST", "/forgot", { body: { email: "nobody@x.com" } }); eq(u.code, 200); ok(!u.body.devLink);
    const k = await call("auth", "POST", "/forgot", { body: { email: "t@x.com" } }); eq(k.code, 200); const rt_ = k.body.devLink.split("#reset/")[1];
    eq((await call("auth", "POST", "/reset", { body: { token: rt_, password: "weak" } })).code, 400);
    eq((await call("auth", "POST", "/reset", { body: { token: rt_, password: "NewPassw0rd" } })).code, 200);
    eq((await call("auth", "GET", "/me", { token: tk })).code, 401, "old token must stop working");
    eq((await call("auth", "POST", "/reset", { body: { token: rt_, password: "AnotherPass1" } })).code, 400, "reset token is single use");
    const l = await call("auth", "POST", "/login", { body: { email: "t@x.com", password: "NewPassw0rd" } }); eq(l.code, 200); tk = l.body.token;
  });
  await t("5 wrong passwords lock the account", async () => {
    for (let i = 0; i < 5; i++) await call("auth", "POST", "/login", { body: { email: "t@x.com", password: "wrong" + i } });
    eq((await call("auth", "POST", "/login", { body: { email: "t@x.com", password: "NewPassw0rd" } })).code, 423);
    store.db.users.find(u => u.email === "t@x.com").lockUntil = 0;
  });
  await t("profile: safety classifier, commute places, photo upload", async () => {
    eq((await call("people", "PUT", "/me", { token: tk, body: { bio: "Call me on 0300 1234567 or whatsapp" } })).code, 400);
    eq((await call("people", "PUT", "/me", { token: tk, body: { bio: "Send the deposit first by western union please" } })).code, 400);
    const body = { name: "Test User", city: "Faisalabad", age: 24, min: 100, max: 250, beds: 1, type: "room", role: "seeker", sleep: 1, clean: 5, guests: 1, noise: 1, w: { sleep: 5, clean: 3, guests: 3, noise: 5 }, bio: "Quiet medical student, early riser, non-smoker", area: "fsd-madina-town", anchor: "fsd-uaf", profession: "Medical student", photo: PNG };
    const r = await call("people", "PUT", "/me", { token: tk, body }); eq(r.code, 200); eq(r.body.area, "fsd-madina-town"); ok(r.body.photo.startsWith("/photos/")); ok(fs.existsSync(path.join(cfg.photosDir, path.basename(r.body.photo))));
    eq((await call("people", "PUT", "/me", { token: tk, body: { area: "nowhere" } })).body.area, "fsd-madina-town", "unknown place ids are ignored");
    eq((await call("people", "PUT", "/me", { token: tk, body: { photo: "data:image/png;base64,AAAAAAAAAAAA" } })).code, 400);
  });
  await t("discover: two-way scores, commute distance, filters, price check", async () => {
    let r = await call("people", "GET", "/", { token: tk }); eq(r.code, 200); eq(r.body.length, 4); ok(r.body.every(o => o.gender === "woman"), "only same-gender profiles are suggested");
    eq((await call("requests", "POST", "/", { token: tk, body: { to: 2 } })).code, 403, "cross-gender requests are rejected"); ok(r.body.every(o => o.tags.length <= 2), "at most two tags per profile");
    const sampleProfile = r.body.find(o => o.name === "Test Profile Three"); ok(sampleProfile.match.you != null && sampleProfile.match.them != null, "mutual score parts"); ok(sampleProfile.match.commute_km != null || sampleProfile.match.area_km != null, "distance present");
    console.log("      ranking:", r.body.map(o => `${o.name}:${o.match.block || o.match.s}`).join(" "), "| engine:", sampleProfile.match.engine);
    r = await call("people", "GET", "/", { token: tk, query: { type: "flat", beds: "2", furn: "1" } }); ok(r.body.every(o => o.type === "flat" && o.beds === 2 && o.furn === 1));
    const h = await call("people", "GET", "/3", { token: tk }); ok(h.body.price && h.body.price.low <= h.body.price.mid && h.body.price.mid <= h.body.price.high, "price band"); ok(["below", "fair", "above"].includes(h.body.price.verdict));
    const p = await call("people", "POST", "/price", { token: tk, body: { city: "London", type: "flat", beds: 2, furn: 1, min: 100, max: 120 } }); eq(p.body.verdict, "below");
    ok(Array.isArray((await call("people", "POST", "/extract", { token: tk, body: { bio: "I'm a night owl nurse. Please no smokers." } })).body.professions));
    const structured = (await call("people", "POST", "/extract", { token: tk, body: { bio: "I'm a senior software engineer at Careem, full-time. I also do freelance graphic design." } })).body;
    ok(Array.isArray(structured.occupations) && structured.occupations.length >= 1, "structured occupations returned");
    ok(structured.occupations.some(o => /software engineer/i.test(o.title) && o.seniority === "Senior"), "seniority parsed");
    ok(structured.occupations.some(o => o.title === "Designer" && o.side && o.employment === "Freelance"), "side profession parsed");
    const wanted = await ai.extract("I'm looking for a student roommate, I'm a software developer.");
    ok(wanted.profession === "Software developer" && !wanted.professions.includes("Student"), "desired roommate profession ignored");
    const analyst = await ai.extract("I work as a data analyst."); eq(analyst.profession, "Data analyst", "profile-facing profession preserves exact title");
    const product = await ai.extract("I'm a product manager."); eq(product.profession, "Product manager", "product manager is not collapsed into project manager");
  });
  await t("people like this person (embeddings, personas, collaborative filtering)", async () => {
    const r = await call("people", "GET", "/3/similar", { token: tk }); eq(r.code, 200); ok(r.body.length >= 1 && r.body.length <= 4); ok(r.body.every(o => o.id !== 3 && o.tags.length <= 2 && Array.isArray(o.why)));
    console.log("      similar profiles:", r.body.map(o => `${o.name} (${o.why.join(", ") || "-"})`).join(" | "));
  });
  await t("fallback reader: occupation, negation and third-person text (works without the AI service)", async () => {
    const x = await ai.extract("My brother is a doctor, I'm just a regular student. Not a night owl. Two dogs, one cat. I'm an electrician and I need a quiet home, it's a must.");
    ok(x.professions.includes("Electrician") && x.professions.includes("Student") && !x.professions.includes("Doctor"), "third-person doctor ignored: " + x.professions); eq(x.traits.sleep, 3, "negated night owl stays neutral");
    eq(x.flags.pets, 1); eq(x.traits.noise, 1); eq(x.importance.noise, 5);
    eq((await ai.extract("I'm a quiet person who loves cooking")).profession, "", "descriptors are not jobs");
  });
  await t("Test Lab interests are private, editable and validated", async () => {\n    const saved = await call("taste", "PUT", "/interests", { token: tk, body: { interests: ["Gaming", "Cooking", " gaming ", "Hiking", "x"] } });\n    eq(saved.code, 200); eq(saved.body.interests.length, 3); eq(saved.body.interests[0], "Gaming");\n    eq((await call("taste", "GET", "/interests", { token: tk })).body.interests.join(","), "Gaming,Cooking,Hiking");\n    eq((await call("taste", "PUT", "/interests", { token: tk, body: { interests: "not-an-array" } })).code, 400);\n  });\n  await t("Taste Lab (needs the AI service): ask, answer, learn, reset", async () => {
    const n = await call("taste", "POST", "/next", { token: tk });
    if (st.engine !== "python") return eq(n.code, 503, "friendly error when the AI service is offline");
    eq(n.code, 200); ok(n.body.example.id < 0 && n.body.example.name, "made-up profile"); let last;
    for (let i = 0; i < 7; i++) { const e = (await call("taste", "POST", "/next", { token: tk })).body.example; last = await call("taste", "POST", "/answer", { token: tk, body: { example: e, answer: e.noise <= 2 } }); eq(last.code, 200); }
    eq(last.body.n, 7); ok(last.body.active, "personal ranking switches on after 6 answers"); eq((await call("taste", "POST", "/answer", { token: tk, body: { example: { id: 5 }, answer: true } })).code, 400, "only shown examples can be answered");
    const s = await call("taste", "GET", "/state", { token: tk }); eq(s.body.n, 7); ok(s.body.explain.length > 0);
    const list = await call("people", "GET", "/", { token: tk }); ok(list.body.some(o => o.match.taste && o.match.taste.n === 7), "ranking carries the personal taste score");
    ok(!JSON.stringify(list.body).includes('"swipes"') && !JSON.stringify(list.body).includes('"X":[['), "taste history is private");
    eq((await call("taste", "POST", "/reset", { token: tk })).code, 200); eq((await call("taste", "GET", "/state", { token: tk })).body.n, 0);
  });
  await t("requests and chat: moderation, smart replies, read receipts", async () => {
    const reqs = (await call("requests", "GET", "/", { token: tk })).body; eq(reqs.incoming.length, 2);
    eq((await call("requests", "POST", `/${reqs.incoming[0].id}/respond`, { token: tk, body: { action: "accept" } })).code, 200);
    const contactId = reqs.incoming[0].user.id;
    let r = await call("messages", "POST", `/${contactId}`, { token: tk, body: { text: "Hi! When can I move in and what is the rent?" } }); eq(r.code, 201); ok(!r.body.warning);
    r = await call("messages", "POST", `/${contactId}`, { token: tk, body: { text: "send the deposit first by western union, no viewing needed" } }); eq(r.code, 400);
    r = await call("messages", "POST", `/${contactId}`, { token: tk, body: { text: "sure, call me on 0300 1234567" } }); eq(r.code, 201); ok(r.body.warning, "contact details trigger a safety warning");
    eq((await call("messages", "POST", "/4", { token: tk, body: { text: "hi" } })).code, 403, "not connected");
    eq(store.db.messages.filter(m => m.from === me.id && m.to === contactId).length, 2, "messages are stored without fabricated replies");
    const s = await call("messages", "POST", "/suggest", { token: tk, body: { text: "Hey, when can you move in?" } }); eq(s.body.intent, "ask_movein"); ok(s.body.suggestions.length === 3);
    const editable = store.db.messages.find(m => m.from === me.id && m.to === contactId && !m.deleted);
    const edited = await call("messages", "PUT", `/${contactId}/${editable.id}`, { token: tk, body: { text: "Updated message text" } }); eq(edited.code, 200); eq(edited.body.text, "Updated message text"); ok(edited.body.edited);
    const deleted = await call("messages", "DELETE", `/${contactId}/${editable.id}`, { token: tk }); eq(deleted.code, 200); ok(store.db.messages.find(m => m.id === editable.id).deleted);
    eq((await call("messages", "PUT", `/${contactId}/${editable.id}`, { token: tk, body: { text: "Trying again" } })).code, 404, "deleted messages cannot be edited");
    store.db.messages.forEach(m => { m.at = Date.now() - 1; });
    eq((await call("messages", "GET", `/${contactId}`, { token: tk })).code, 200); eq((await call("messages", "GET", "/unread", { token: tk })).body.n, 0);
    const outgoing = await call("requests", "POST", "/", { token: tk, body: { to: 1 } }); eq(outgoing.code, 201);
  });
  await t("requests remain pending until the recipient responds", async () => {
    const outgoing = (await call("requests", "GET", "/", { token: tk })).body.outgoing.find(q => q.user.id === 1);
    eq(outgoing.status, "pending");
    const recipientToken = JSON.stringify({ uid: 1, tv: 0 });
    const response = await call("requests", "POST", `/${outgoing.id}/respond`, { token: recipientToken, body: { action: "accept" } });
    eq(response.code, 200); eq(response.body.status, "accepted");
  });
  await t("admin retraining endpoint is protected and talks to the AI service", async () => {
    eq((await call("admin", "POST", "/retrain", { token: tk })).code, 403);
    cfg.adminEmails = ["t@x.com"];\n    const overview = await call("admin", "GET", "/overview", { token: tk }); eq(overview.code, 200); ok(overview.body.users >= 6);\n    const users = await call("admin", "GET", "/users", { token: tk }); eq(users.code, 200); ok(users.body.some(u => u.email === "t@x.com"));\n    eq((await call("admin", "GET", "/reports", { token: tk })).code, 200);\n    const r = await call("admin", "POST", "/retrain", { token: tk });
    if (st.engine === "python" && cfg.aiAdminToken) eq(r.code, 202); else eq(r.code, 502, "AI service offline or token unset");
  });
  await t("S3 photo storage adapter", async () => {
    Object.assign(cfg, { s3Bucket: "test-bucket", s3Region: "eu-west-1" }); const u = { photo: "" };
    eq(await photos.save(u, PNG), null); ok(u.photo.startsWith("https://test-bucket.s3.eu-west-1.amazonaws.com/photos/"), u.photo); eq(s3calls[0].t, "put"); eq(s3calls[0].a.Bucket, "test-bucket");
    await photos.remove(u); eq(s3calls[1].t, "del"); eq(u.photo, ""); cfg.s3Bucket = "";
  });
  await t("MongoDB adapter persists changes and reloads them", async () => {
    const mk = require(root + "store/mongo"), a = await mk("mongodb://fake", "t"), d = { users: [], requests: [], messages: [], reports: [], nextId: 100 };
    await a.load(d); d.users.push({ id: 1, email: "a@x", name: "A" }, { id: 2, email: "b@x", name: "B" }); d.requests.push({ id: 3, from: 1, to: 2 }); d.nextId = 105; await a.flush(d);
    d.users[0].name = "A2"; d.requests.length = 0; await a.flush(d);
    const b = await mk("mongodb://fake", "t"), d2 = { users: [], requests: [], messages: [], reports: [], nextId: 100 }; await b.load(d2);
    eq(d2.users.length, 2); eq(d2.users[0].name, "A2"); eq(d2.requests.length, 0); eq(d2.nextId, 105);
  });
  await t("WebSocket server: tickets, push, typing, 16-bit and 64-bit frames", async () => {
    if (typeof WebSocket === "undefined") return console.log("      (skipped: needs Node 22's built-in WebSocket client)");
    const server = http.createServer(), got = []; rt.attach(server, (uid, m) => got.push([uid, m]));
    await new Promise(r => server.listen(0, "127.0.0.1", r)); const port = server.address().port, ticket = rt.issueTicket(77), ws = new WebSocket(`ws://127.0.0.1:${port}/ws?ticket=${ticket}`), msgs = [];
    ws.onmessage = e => msgs.push(JSON.parse(e.data)); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("websocket error")); });
    rt.send(77, { type: "message", text: "hello" }); await sleep(100); ok(msgs[0] && msgs[0].text === "hello", "server push");
    ws.send(JSON.stringify({ type: "typing", to: 5, pad: "y".repeat(300) })); await sleep(100); ok(got[0] && got[0][0] === 77 && got[0][1].type === "typing", "client frame with 16-bit length");
    rt.send(77, { type: "big", d: "x".repeat(70000) }); await sleep(250); ok(msgs.some(m => m.type === "big"), "64-bit length frame");
    const closed = await new Promise(res => { const w2 = new WebSocket(`ws://127.0.0.1:${port}/ws?ticket=${ticket}`); w2.onopen = () => res(false); w2.onerror = () => res(true); w2.onclose = () => res(true); });
    ok(closed, "a ticket can be used only once"); ws.close(); await sleep(50); server.close(); server.closeAllConnections && server.closeAllConnections();
  });
  console.log(failed ? `\n${failed} test(s) failed` : "\nall tests passed"); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
})();
