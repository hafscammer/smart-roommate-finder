import { api, token, setToken } from "./api.js";
import { esc, ic, TYPE, IMP, TR, snap, hue, avatar, chips, ring, seg, tog, complete, card, chipsOf, chipsHtml, cmpPanel, distText, money, COUNTRY_CURRENCY, currencyForCountry } from "./components.js";
import { connect, disconnect, onEvent, send as wsSend, live as wsLive } from "./ws.js";
import { openCropper } from "./crop.js";
const $ = s => document.querySelector(s), app = $("#app"), side = $("#side");
let me = null, F = { sort: "match" }, mode = "login", timer, poll, step = 0, lastTh = "", convos = [], B = { req: 0, msg: 0 }, AIS = null, touched = new Set(), xt, ct, pt, photoNew, devLink = "", typingT, lastTyping = 0;
const ST = { 3: "3 months", 6: "6 months", 12: "12+ months" }, STEPS = 4;
const THEME_KEY = "roomiematch-theme";
function setTheme(theme) { document.documentElement.dataset.theme = theme; try { localStorage.setItem(THEME_KEY, theme); } catch (e) {} const b = $("#theme-toggle"); if (b) { b.textContent = theme === "dark" ? "☼" : "☾"; b.setAttribute("aria-label", theme === "dark" ? "Switch to light appearance" : "Switch to dark appearance"); b.setAttribute("title", b.getAttribute("aria-label")); b.setAttribute("aria-pressed", String(theme === "dark")); } }
function initTheme() { let saved = "light"; try { saved = localStorage.getItem(THEME_KEY) || "light"; } catch (e) {} setTheme(saved === "dark" ? "dark" : "light"); }

const STARTERS = [["Night owl", "I'm a night owl who works late."], ["Early bird", "I'm an early riser and love mornings."], ["Tidy", "I keep the place very tidy."], ["Relaxed", "I'm relaxed about mess."], ["Hosts friends", "I love hosting friends and game nights."], ["Needs quiet", "I need a quiet home to study, it's a must."], ["Works from home", "I work from home."], ["No smokers", "Please no smokers."], ["Has a pet", "I have a cat."]];
const sk = n => Array(n).fill('<div class="sk"></div>').join("");
const fill = (f, V) => [...f.elements].forEach(e => { if (!e.name) return; const v = V[e.name] ?? ""; e.type === "radio" ? (e.checked = String(e.value) === String(v)) : e.type === "checkbox" ? (e.checked = !!v) : (e.value = v); });
const toast = (m, bad) => { const t = $("#toast"); t.textContent = m; t.style.background = bad ? "var(--bad)" : ""; t.style.color = bad ? "#fff" : ""; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 3000); };
const to = t => (location.hash === "#" + t ? go() : (location.hash = t));
const time = ts => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const route = () => { const [p, a] = (location.hash.slice(1) || "home").split("/"); if (p === "verify" || p === "reset") return [p, a]; return [me ? (views[p] && p !== "auth" ? p : "home") : "auth", a]; };

function nav() {
  if (!me) { side.innerHTML = '<div class="brandrow"><div class="logo">RoomieMatch</div><button id="theme-toggle" class="g sm theme-toggle" type="button" data-act="theme">☾</button></div>'; setTheme(document.documentElement.dataset.theme || "light"); return; }
  const [p] = route(), L = [["home", "Home", "home"], ["discover", "Discover", "search"], ["requests", "Requests", "bell", B.req], ["chat", "Messages", "chat", B.msg], ["profile", "My profile", "user"], ["lab", "AI Lab", "sparkles"], ["testlab", "Test Lab", "flask-conical"]];
  side.innerHTML = '<div class="brandrow"><div class="logo">RoomieMatch</div><button id="theme-toggle" class="g sm theme-toggle" type="button" data-act="theme">☾</button></div>' + L.map(([h, l, i, n]) => `<a class="nl ${p === h || (h === "discover" && p === "u") ? "on" : ""}" href="#${h}">${ic(i)}<span>${l}</span>${n ? `<em class="bd">${n}</em>` : ""}</a>`).join("") +
    (AIS ? `<small class="aib" title="Which engine scores your matches">AI: ${esc(AIS.label)}</small>` : "") + `<div class="me">${avatar(me, "sm")}<div><b>${esc(me.name)}</b><br><a href="#" data-act="out"><small>Log out</small></a></div></div>`;
  setTheme(document.documentElement.dataset.theme || "light");
}
async function badges() {
  try {
    // AI status is effectively static for this deployment; fetch it once rather
    // than adding another request to every badge refresh.
    const tasks = [api("/requests"), api("/messages/unread")];
    if (!AIS) tasks.push(api("/ai/status"));
    const [r, m, s] = await Promise.all(tasks);
    if (s) AIS = s;
    B.req = r.incoming.filter(q => q.status === "pending").length;
    B.msg = m.n;
    nav();
  } catch (e) {}
}

const views = {
  auth() {
    const su = mode === "signup", fg = mode === "forgot";
    app.innerHTML = `<div class="land"><section class="pitch"><div class="logo">RoomieMatch</div><h1>Find a roommate you will actually get along with.</h1>
    <ul><li>Two-way AI scores: how well they fit you and how well you fit them</li><li>Tags and professions read from your own words</li><li>Commute distance, price checks and safety screening built in</li><li>Live chat with typing indicators, read receipts and smart replies</li></ul></section>
    <section class="formside"><form id="af" class="auth"><h2>${fg ? "Reset your password" : su ? "Create your account" : "Welcome back"}</h2><p class="mu">${fg ? "Enter your email and we will send you a reset link." : su ? "It takes a minute. You can finish your profile next." : "Log in to see your matches."}</p>
    ${su ? '<label>Full name<input name="name" autocomplete="name" required></label>' : ""}<label>Email<input name="email" type="email" autocomplete="email" required></label>
    ${fg ? "" : `<label>Password<input name="password" type="password" autocomplete="${su ? "new-password" : "current-password"}" required></label>`}
    <div class="err" id="err" role="alert"></div><button class="wide">${fg ? "Send reset link" : su ? "Sign up" : "Log in"}</button>
    <p class="mu">${fg ? '<a href="#" data-act="mode" data-m="login">Back to log in</a>' : `${su ? "Already registered?" : "New here?"} <a href="#" data-act="mode" data-m="${su ? "login" : "signup"}">${su ? "Log in" : "Create an account"}</a>${su ? "" : ' · <a href="#" data-act="mode" data-m="forgot">Forgot password?</a>'}`}</p>
    ${mode === "login" ? '<div class="note"><small>Demo account: ayesha@demo.test / Demo1234!</small></div>' : ""}</form></section></div>`;
  },

  async lab() {
    app.innerHTML = `<div class="vb"><div><h2>AI Lab</h2><p class="mu">A live look at RoomieMatch's matching and rule-based analysis services.</p></div><span class="ver">MODEL OBSERVABILITY</span></div><div id="lab-content"><div class="sk"></div></div>`;
    let s; try { s = await api("/ai/status"); } catch (e) { $("#lab-content").innerHTML = `<div class="note">${esc(e.message)}</div>`; return; }
    const root = $("#lab-content"); if (!root) return;
    if (s.engine !== "python" || !s.metrics) { root.innerHTML = `<div class="lab-status"><div><span class="live-dot"></span><b>JavaScript rules engine active</b><small class="mu">Python ML inference: not connected · automatic fallback enabled</small></div><div><small class="mu">Deployment mode</small><b>Cloudflare Workers</b></div></div>
      <div class="stats"><div class="stat"><b>Available</b><small class="mu">Two-way compatibility scoring</small></div><div class="stat"><b>Available</b><small class="mu">Lifestyle and occupation extraction</small></div><div class="stat"><b>Available</b><small class="mu">Tags, rent estimates and moderation</small></div></div>
      <div class="lab-grid"><section class="pan"><h3>Active engine</h3><div class="lab-line"><b>Matching</b><span>Weighted lifestyle, budget, location and property rules</span></div><div class="lab-line"><b>Text analysis</b><span>Sentence cues, negation handling and occupation evidence</span></div><div class="lab-line"><b>Safety</b><span>Rule-based message moderation fallback</span></div><div class="lab-line"><b>Learning</b><span>Feedback is stored; this Worker does not train a model</span></div></section>
      <section class="pan"><h3>Python ML engine</h3><p class="mu">The original scikit-learn service remains in the repository. It can provide trained compatibility, tag and text models when deployed separately and configured through the Worker service bindings.</p><p class="mu">No paid hosting, new secrets, database migrations or live deployment are required for this workspace update.</p></section></div>
      <div class="note"><b>Honest status:</b> the Worker is functional, but its current responses are rule-based. No synthetic benchmark or ML accuracy is displayed as if it came from a connected model.</div>
      <div class="row"><a class="btn" href="#testlab">Open Test Lab</a><a class="btn g" href="https://github.com/hafscammer/smart-roommate-finder/tree/main/ai-service" target="_blank" rel="noopener">View Python ML source</a></div>`; return; }
    const m = s.metrics, c = m.compat || {}, r = m.ranking || {}, t = m.tags || {}, x = m.extract || {}, nd = r.ndcg5 || {};
    const pct = v => Number.isFinite(+v) ? `${Math.round(+v * 1000) / 10}%` : "—", date = s.trained_at ? new Date(s.trained_at).toLocaleString() : "Unknown";
    const metric = (label, value, hint) => `<div class="stat"><b>${value}</b><small class="mu">${label}</small><small class="mu">${hint || ""}</small></div>`;
    root.innerHTML = `<div class="lab-status"><div><span class="live-dot"></span><b>Python inference online</b><small class="mu">${esc(s.model || "ML model")} · scikit-learn ${esc(s.sklearn || "")}</small></div><div><small class="mu">Model trained</small><b>${esc(date)}</b></div></div>
      <div class="stats">${metric("Compatibility AUC", pct(c.auc), "User-disjoint test split")}${metric("Ranking NDCG@5", pct(nd.mutual), "Mutual preference ranking")}${metric("Tag micro F1", pct(t.micro_f1), "Synthetic held-out labels")}${metric("Lifestyle extraction", pct(x.level_acc), "Sentence-level test set")}</div>
      <div class="lab-grid"><section class="pan"><h3>Model architecture</h3><div class="lab-line"><b>Compatibility</b><span>HistGradientBoosting · two-way scoring</span></div><div class="lab-line"><b>Text features</b><span>Word + character TF-IDF · sentence-level extraction</span></div><div class="lab-line"><b>Personas</b><span>K-means clustering</span></div><div class="lab-line"><b>Ranking</b><span>${esc(r.choice || "Mutual score")}</span></div><div class="lab-line"><b>Collaborative filtering</b><span>${s.collab_active ? "Active" : "Waiting for enough real interactions"}</span></div></section>
      <section class="pan"><h3>Learning loop</h3><div class="lab-big">${Number(s.n_real || 0).toLocaleString()}</div><b>Real labelled interactions</b><p class="mu">${Number(s.n_profiles || 0).toLocaleString()} synthetic bootstrap profiles · ${Number(s.n_pairs || 0).toLocaleString()} synthetic pairs</p><p class="mu">${Number(s.n_events || 0).toLocaleString()} collaborative events · ${s.training ? "Retraining in progress" : "Model idle"}</p><p class="mu">New Good fit / Not for me feedback is included in the next training run.</p></section></div>
      <section class="pan"><h3>What the current benchmark says</h3><div class="lab-bars"><div><span>Mutual model</span><i><b style="width:${Math.max(0,Math.min(100,(nd.mutual || 0)*100))}%"></b></i><strong>${pct(nd.mutual)}</strong></div><div><span>One-way model</span><i><b style="width:${Math.max(0,Math.min(100,(nd.forward || 0)*100))}%"></b></i><strong>${pct(nd.forward)}</strong></div><div><span>Original rule baseline</span><i><b style="width:${Math.max(0,Math.min(100,(nd.rule || 0)*100))}%"></b></i><strong>${pct(nd.rule)}</strong></div></div><p class="mu">AUC measures pair discrimination; NDCG@5 measures ordering quality in candidate lists. They are different metrics.</p></section>
      <div class="note"><b>Research honesty:</b> ${Number(s.n_real || 0) === 0 ? "The current benchmark is synthetic. These scores are not evidence of real-world roommate prediction accuracy yet." : "Real user labels have entered training. Keep collecting independent test labels and monitor calibration and group-level performance."} Phrase-match evidence for occupation is a deterministic text cue, not a calibrated probability.</div>`;
  },

  async testlab() {
    app.innerHTML = `<div class="vb"><div><h2>Test Lab</h2><p class="mu">Probe the live extraction and tag endpoints with controlled descriptions.</p></div><span class="ver">INTERACTIVE QA</span></div>
      <section class="pan testlab-panel">
        <div class="row testlab-presets"><span class="lb">Load a test case</span>
          <button class="g sm" type="button" data-act="test-sample" data-sample="mixed">Mixed lifestyle</button>
          <button class="g sm" type="button" data-act="test-sample" data-sample="negation">Negation check</button>
          <button class="g sm" type="button" data-act="test-sample" data-sample="occupation">Occupation context</button>
        </div>
        <label for="test-bio">Roommate description</label>
        <textarea id="test-bio" rows="5" maxlength="1000" placeholder="Write a realistic roommate description (up to 1,000 characters)..."></textarea>
        <div class="row testlab-actions"><small class="mu" id="test-count">0 / 1000</small><button type="button" data-act="test-run">Run extraction tests</button></div>
      </section>
      <div id="test-results" aria-live="polite"><div class="pan"><b>Ready to test</b><p class="mu">Choose a sample or enter your own description. The results will show the live engine response, extracted lifestyle signals, occupation evidence and profile tags.</p></div></div>`;
  },

  async verify(token) {
    app.innerHTML = '<div class="formside"><div class="auth pan"><h2>Verifying...</h2></div></div>';
    let msg, good = false;
    try { await api("/auth/verify", "POST", { token }); good = true; msg = "Your email is verified. You can now send requests and messages."; if (me) me = await api("/auth/me"); } catch (e) { msg = e.message; }
    devLink = "";
    app.innerHTML = `<div class="formside"><div class="auth pan"><h2>${good ? "Email verified" : "Link problem"}</h2><p class="${good ? "" : "bad"}">${esc(msg)}</p><a class="btn" href="#${me ? "home" : ""}">${me ? "Continue" : "Log in"}</a></div></div>`;
    nav(); banner();
  },

  reset(token) {
    app.innerHTML = `<div class="formside"><form id="rf" class="auth pan" data-token="${esc(token || "")}"><h2>Choose a new password</h2><label>New password<input name="password" type="password" autocomplete="new-password" required></label><small class="mu">At least 8 characters with a letter and a number.</small><div class="err" id="err" role="alert"></div><button class="wide">Save new password</button></form></div>`;
  },

  async home() {
    app.innerHTML = `<h2>Hi ${esc(me.name.split(" ")[0])}</h2><p class="mu">Here is how your search is going.</p><div class="stats" id="st"></div><div id="cp"></div><h3>Top matches for you</h3><div class="grid" id="g">${sk(3)}</div>`;
    const [L] = await Promise.all([api("/people?sort=match"), badges()]), top = L.filter(o => !o.match.block);
    if (!$("#st")) return;
    $("#st").innerHTML = [["Strong matches", top.filter(o => o.match.s >= 75).length, "discover"], ["Requests waiting", B.req, "requests"], ["Unread messages", B.msg, "chat"]].map(([l, n, h]) => `<a class="stat" href="#${h}"><b>${n}</b><small class="mu">${l}</small></a>`).join("");
    const pc = complete(me); $("#cp").innerHTML = pc < 100 ? `<div class="note"><b>Your profile is ${pc}% complete.</b> A full profile gets better matches. <a href="#profile">Finish it now</a><div class="mt"><i style="width:${pc}%"></i></div></div>` : "";
    $("#g").innerHTML = top.slice(0, 3).map(card).join("") || '<div class="empty"><b>No matches yet</b></div>';
  },

  discover() {
    app.innerHTML = `<h2>Discover</h2><p class="mu">Ranked by AI compatibility with you.</p><form class="tools" id="fl">
    <div class="row"><input name="city" placeholder="City" aria-label="City"><input name="max" type="number" placeholder="Max budget (${me.currency || "PKR"})" aria-label="Max budget"><select name="sort" aria-label="Sort"><option value="match">Best match</option><option value="budget">Lowest budget</option><option value="new">Newest</option></select></div>
    <div class="row"><span class="lb">Property</span>${seg("type", [["", "Any"], ...Object.entries(TYPE)])}<span class="lb">Bedrooms</span>${seg("beds", [["", "Any"], [1, "1"], [2, "2"], [3, "3+"]])}</div>
    <div class="row"><span class="lb">Who</span>${seg("role", [["", "Everyone"], ["host", "Offering"], ["seeker", "Seeking"]])}${tog("furn", "Furnished")}${tog("saved", "Saved only")}</div></form><div class="grid" id="g">${sk(6)}</div>`;
    fill($("#fl"), F); load();
  },

  async u(id) {
    app.innerHTML = sk(1);
    const o = await api("/people/" + id), m = o.match;
    const act = { "": m.block ? '<button disabled>Not compatible</button>' : `<button data-act="conn" data-id="${o.id}">Send request</button>`, "pending-out": '<button disabled>Request sent</button>', "pending-in": '<a class="btn" href="#requests">Review their request</a>', accepted: `<a class="btn" href="#chat/${o.id}">Message</a>`, declined: '<button disabled>Declined</button>', expired: `<button data-act="conn" data-id="${o.id}">Send again</button>` }[o.rel];
    const facts = [["Property", TYPE[o.type]], ["Bedrooms", o.beds], ["Furnished", o.furn ? "Yes" : "No"], ["Budget", `${money(o.min,o.currency)}-${money(o.max,o.currency)}/mo`], ["Move-in", o.movein || "Flexible"], ["Stay", ST[o.stay] || "6 months"]];
    app.innerHTML = `<a href="#discover" class="mu">&larr; Back to discover</a><div class="hero"><div class="cb" style="--h:${hue(o.name)}"></div><div class="hd">${avatar(o, "lg")}
    <div class="gr"><h2>${esc(o.name)}, ${o.age}</h2><span class="mu">${o.profession ? esc(o.profession) + " · " : ""}${esc(o.city || "No city yet")} · ${o.role === "host" ? "Offering" : "Looking for"} a ${TYPE[o.type].toLowerCase()}${o.verified ? ' · <span class="ver">Verified</span>' : ""}</span></div>${ring(m)}</div>
    <div class="acts">${act}<button class="g ${o.saved ? "on" : ""}" data-act="save" data-id="${o.id}">${ic("heart")} ${o.saved ? "Saved" : "Save"}</button><button class="g" data-act="block" data-id="${o.id}">Block</button><button class="g" data-act="report" data-id="${o.id}">Report</button></div></div>
    <div class="cols"><section class="pan"><h3 style="margin-top:0">About</h3><p>${esc(o.bio || "No description yet.")}</p><div>${chips(o.tags)}</div>${o.persona ? `<p class="mu" style="margin:8px 0 0">Roommate persona: <b>${esc(o.persona)}</b></p>` : ""}<h3>Lifestyle</h3><div>${chipsHtml(chipsOf(o)) || '<span class="mu">Not specified</span>'}</div></section>
    <section class="pan"><h3 style="margin-top:0">Place and budget</h3><dl class="facts2">${facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>${priceHtml(o)}${distHtml(m)}
    <h3>Compatibility</h3><p class="mu">Curious how your lifestyles line up? Open the comparison whenever you like.</p><button class="g" data-act="cmp" aria-expanded="false">Compare lifestyle with you</button></section></div>
    <section class="pan" id="cmp" hidden style="margin-top:16px">${cmpPanel(o, m, me)}</section><section class="pan" id="sim" hidden style="margin-top:16px"></section>`;
    api(`/people/${id}/similar`).then(L => { const box = $("#sim"); if (!box || !L.length) return; box.innerHTML = `<h3 style="margin-top:0">People like ${esc(o.name)}</h3><p class="mu">Similar lifestyle, wording and persona${L.some(x => x.why.includes("liked by similar people")) ? ", and liked by the same people" : ""}.</p><div class="grid">${L.map(card).join("")}</div>`; box.hidden = false; }).catch(() => {});
  },

  profile() {
    step = 0; touched = new Set(); photoNew = undefined; const sec = (t, h) => `<section data-s hidden><h3>${t}</h3>${h}</section>`;
    app.innerHTML = `<h2>My profile</h2><p class="mu" id="stp"></p><div class="prog"><i id="pg"></i></div><form id="pf" class="wiz">
    ${sec("About you", `<div class="photo"><div id="pp" aria-label="Profile photo preview"></div><div class="photo-tools"><div class="photo-actions"><button type="button" class="g sm" data-act="photo">Upload photo</button> <button type="button" class="g sm" data-act="photo-rm" disabled>Remove</button></div><p class="photo-status mu" id="photo-status" aria-live="polite">No profile photo selected</p><p class="mu"><small>Optional. JPG, PNG or WebP, up to 10 MB. Position your face inside the circle before saving.</small></p><input type="file" id="pf-file" accept="image/jpeg,image/png,image/webp" hidden></div></div><div class="two"><label>Name<input name="name" required></label><label>Age<input name="age" type="number" min="18" max="99"></label></div><div class="two"><label>City<input name="city" required></label><label>Country<select name="country">${Object.keys(COUNTRY_CURRENCY).map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join("")}</select></label></div><div class="two"><label>Gender<select name="gender"><option value="">Prefer not to say</option><option value="female">Female</option><option value="male">Male</option></select></label><label>Roommate gender preference<select name="gender_preference"><option value="any">Any gender</option><option value="female">Female roommates</option><option value="male">Male roommates</option></select></label></div><label>I am</label>${seg("role", [["seeker", "Looking for a place"], ["host", "Offering a place"]])}`)}
    ${sec("The place", `<label>Property type</label>${seg("type", Object.entries(TYPE))}<label>Bedrooms</label>${seg("beds", [[1, "1"], [2, "2"], [3, "3"], [4, "4+"]])}<div class="seg">${tog("furn", "Furnished")}</div><div class="two"><label>Area<select name="area" id="sel-area"></select></label><label>Study or work location<select name="anchor" id="sel-anchor"></select></label></div><p class="mu"><small>Used to rank people by commute distance.</small></p><div class="two"><label>Min budget (<span data-currency-label>PKR</span>/mo)<input name="min" type="number" min="0"></label><label>Max budget (<span data-currency-label>PKR</span>/mo)<input name="max" type="number" min="0"></label></div><div class="pricebox" id="pricebox" hidden></div><div class="two"><label>Move-in date<input name="movein" type="date"></label><div><label>Stay length</label>${seg("stay", [["3", "3 mo"], ["6", "6 mo"], ["12", "12+ mo"]])}</div></div>`)}
    ${sec("In your words", `<p class="mu">Describe yourself and the home you want. The AI reads it and fills in your lifestyle, habits and must-haves for you.</p>
      <textarea name="bio" rows="6" maxlength="500" placeholder="Example: I'm a student who studies late and loves quiet evenings. I keep the kitchen spotless, it's a must. No smokers please."></textarea>
      <div class="seg starters">${STARTERS.map(([l, t]) => `<button type="button" class="g sm" data-act="starter" data-t="${esc(t)}">+ ${l}</button>`).join("")}</div>
      <div class="aipanel"><div class="aih"><b>What the AI understood</b><small class="mu" id="aistat"></small></div><div id="aichips"></div><div id="aievidence" class="ai-evidence" aria-live="polite"></div></div>
      <details class="adj"><summary>Not quite right? Adjust manually</summary><div class="q"><b>Profession</b><input name="profession" maxlength="40" placeholder="e.g. Software developer"></div>${TR.map(t => `<div class="q"><b>${t.q}</b>${seg(t.k, t.o)}<small class="mu">How much does this matter to you?</small>${seg("w_" + t.k, IMP)}</div>`).join("")}
      <div class="q"><b>Habits</b><div class="seg">${tog("smoke", "I smoke")}${tog("pets", "I have pets")}${tog("wfh", "I work from home")}${tog("veg", "Vegetarian")}</div></div>
      <div class="q"><b>Dealbreakers</b><div class="seg">${tog("nosmoke", "No smokers")}${tog("nopets", "No pets")}</div></div></details>`)}
    ${sec("Review", `<div id="rv"></div><div class="note"><b>AI tags (up to 2):</b> <span id="pt"></span></div><div class="err" id="err" role="status"></div>`)}
    <div class="nav2"><button type="button" class="g" data-act="back">Back</button><div class="navr"><button type="button" data-act="next">Next</button><button id="sv" hidden>Save profile</button></div></div></form>
    <p><a href="#" data-act="out">Log out</a></p>`;
    fill($("#pf"), { ...me, country: me.country || "Pakistan", gender_preference: me.gender_preference_custom ? (me.gender_preference || "any") : (me.gender || "any"), beds: Math.min(me.beds, 4), ...Object.fromEntries(TR.flatMap(t => [[t.k, snap(me[t.k])], ["w_" + t.k, snap(me.w[t.k])]])) }); $("#pf").elements.gender_preference.dataset.custom = me.gender_preference_custom ? "1" : ""; syncCurrencyLabels(); show(); paintChips(); paintPhoto(); $("#sel-area").dataset.v = me.area || ""; $("#sel-anchor").dataset.v = me.anchor || ""; detectCountry(me.city || "");
  },

  async requests() {
    app.innerHTML = `<h2>Requests</h2><div class="pan" id="rq" style="margin-top:14px">${sk(1)}</div>`;
    const { incoming, outgoing } = await api("/requests");
    const row = (q, r) => `<div class="rq"><a class="who" href="#u/${q.user.id}">${avatar(q.user, "sm")}<span><b>${esc(q.user.name)}</b><br><small class="mu">${esc(q.user.city)} · ${q.user.match.block ? "incompatible" : q.user.match.s + "% match"}</small></span></a><span>${r}</span></div>`;
    const tag = s => `<span class="pill st-${s}">${s}</span>`, msg = q => `<a class="btn" href="#chat/${q.user.id}">Message</a>`;
    const rin = q => q.status === "pending" ? `<button data-act="acc" data-id="${q.id}">Accept</button> <button class="g" data-act="dec" data-id="${q.id}">Decline</button>` : q.status === "accepted" ? msg(q) : tag(q.status);
    if ($("#rq")) $("#rq").innerHTML = `<h3 style="margin-top:0">Received</h3>${incoming.map(q => row(q, rin(q))).join("") || '<p class="mu">No requests yet.</p>'}<h3>Sent</h3>${outgoing.map(q => row(q, q.status === "accepted" ? msg(q) : tag(q.status))).join("") || '<p class="mu">Send a request from someone\'s profile.</p>'}`;
  },

  async chat(id) {
    app.innerHTML = `<h2>Messages</h2><div class="chat ${id ? "open" : ""}"><aside id="cl" aria-label="Conversations"><div class="cl-head"><b>Conversations</b><span id="cl-count" class="mu"></span><input id="cl-search" type="search" placeholder="Search conversations" aria-label="Search conversations" autocomplete="off"></div><div id="cl-items"><div class="empty"><span class="mu">Loading conversations…</span></div></div></aside><section id="th"><div class="empty"><b>Select a conversation</b><p class="mu">Your accepted connections appear here, with their latest message previews.</p></div></section></div>`;
    lastTh = "";
    await convoList(id);
    if (id) await thread(+id);
    // Poll only as a fallback when WebSockets are unavailable, and never while
    // the tab is in the background. A slower fallback avoids needless D1 reads.
    poll = setInterval(async () => {
      if (wsLive() || document.hidden || !document.querySelector("#cl")) return;
      const selected = route()[1];
      try { await convoList(selected); if (selected) await thread(+selected, true); } catch (e) {}
    }, 10000);
  },
};

async function load() {
  const q = new URLSearchParams(Object.entries(F).filter(([, v]) => v)), g = $("#g");
  try { const L = await api("/people?" + q); if ($("#g")) $("#g").innerHTML = L.map(card).join("") || '<div class="empty"><b>No one fits those filters</b><p class="mu">Clear a filter or raise your budget.</p></div>'; }
  catch (e) { if (g) g.innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}
async function convoList(id) {
  const host = $("#cl-items") || $("#cl");
  if (!host) return;
  const listHost = host;
  const search = $("#cl-search"), query = (search?.value || "").trim().toLowerCase();
  const list = await api("/messages");
  // A route change can detach the old chat DOM while the request is in flight.
  if (!listHost.isConnected || !document.querySelector("#cl")) return;
  convos = Array.isArray(list) ? list.filter(x => x?.user) : [];
  const shown = convos.filter(x => !query || `${x.user.name || ""} ${x.last?.text || ""}`.toLowerCase().includes(query));
  const count = $("#cl-count");
  if (count) count.textContent = `${convos.length} ${convos.length === 1 ? "chat" : "chats"}`;
  listHost.innerHTML = shown.map(x => {
    const active = Number(id) === Number(x.user.id);
    const preview = x.last?.text ? x.last.text : "You are connected · say hello";
    const stamp = x.last?.at ? time(x.last.at) : "";
    return `<a class="ci ${active ? "on" : ""}" href="#chat/${x.user.id}" aria-current="${active ? "page" : "false"}">${avatar(x.user, "sm")}<div class="ci-copy"><b>${esc(x.user.name)}</b><small class="mu">${esc(preview)}</small></div><div class="ci-meta">${x.unread ? `<em class="bd">${x.unread}</em>` : ""}<small class="mu">${esc(stamp)}</small></div></a>`;
  }).join("") || `<p class="mu cl-empty">${query ? "No conversations match your search." : "No connections yet. Accepted roommate connections will appear here."}</p>`;
}
async function thread(id, quiet) {
  const c = convos.find(x => Number(x.user.id) === Number(id)), t = $("#th");
  if (!t || !t.isConnected) return;
  if (!c) {
    if (!quiet) t.innerHTML = `<div class="empty"><b>Conversation unavailable</b><p class="mu">This person may no longer be a connected roommate.</p><a href="#chat">Back to conversations</a></div>`;
    return;
  }
  const L = await api("/messages/" + id);
  // Guard against stale async responses after navigating to another route/chat.
  if (!t.isConnected || $("#th") !== t || Number(route()[1]) !== Number(id)) return;
  if (!quiet || !t.querySelector("#ms")) {
    t.innerHTML = `<header class="th"><a href="#chat" class="mu back-chat" aria-label="Back to conversations">&larr;</a>${avatar(c.user, "sm")}<div class="chat-person"><b>${esc(c.user.name)}</b><small id="connection-status" class="mu">${wsLive() ? "Live connection" : "Reconnecting · messages will sync"}</small></div><a href="#u/${id}"><small>View profile</small></a></header><div class="ms" id="ms" aria-live="polite"></div><div class="typing" id="ty" hidden>${esc(c.user.name)} is typing...</div><form id="mf" data-to="${id}"><input name="text" aria-label="Write a message" placeholder="Write a message" maxlength="1000" autocomplete="off" required><button>Send</button></form>`;
    lastTh = "";
  }
  const ms = t.querySelector("#ms");
  if (!ms) return;
  const sig = L.map(m => m.id + (m.read ? "r" : "")).join(",");
  if (sig !== lastTh) {
    const first = lastTh === "";
    const nearBottom = ms.scrollHeight - ms.scrollTop - ms.clientHeight < 90;
    const mine = [...L].reverse().find(m => Number(m.from) === Number(me.id));
    const end = L[L.length - 1];
    const stick = first || (end && Number(end.from) === Number(me.id)) || nearBottom;
    lastTh = sig;
    ms.innerHTML = L.map(m => `<div class="bub ${Number(m.from) === Number(me.id) ? "me" : ""}">${esc(m.text)}<small>${time(m.at)}${mine && m.id === mine.id && m.read ? " · Seen" : ""}</small></div>`).join("") || '<p class="mu">No messages yet. Say hello.</p>';
    if (stick) ms.scrollTop = ms.scrollHeight;
  }
}

function show() {
  const S = [...document.querySelectorAll("[data-s]")]; S.forEach((s, i) => (s.hidden = i !== step));
  $("#pg").style.width = ((step + 1) / STEPS) * 100 + "%"; $("#stp").textContent = `Step ${step + 1} of ${STEPS}: ${S[step].querySelector("h3").textContent}`;
  $("#sv").hidden = step < STEPS - 1; $("[data-act=next]").hidden = step >= STEPS - 1; $("[data-act=back]").style.visibility = step ? "visible" : "hidden";
  if (step === 1) { loadPlaces(); priceNow(); }
  if (step === STEPS - 1) renderReview();
}
function read(f) {
  const d = new FormData(f), n = k => +d.get(k), m = { w: {} };
  ["name", "city", "country", "gender", "gender_preference", "bio", "role", "type", "movein", "stay", "profession", "area", "anchor"].forEach(k => (m[k] = d.get(k) || ""));
  m.gender_preference_custom = f.elements.gender_preference?.dataset.custom === "1" ? 1 : 0; m.age = n("age") || 22; ["min", "max", "beds"].forEach(k => (m[k] = n(k))); m.currency = currencyForCountry(m.country || "Pakistan");
  ["smoke", "pets", "wfh", "veg", "nosmoke", "nopets", "furn"].forEach(k => (m[k] = d.get(k) ? 1 : 0));
  TR.forEach(t => { m[t.k] = n(t.k) || 3; m.w[t.k] = n("w_" + t.k) || 3; }); return m;
}
const setRadio = (f, n, v) => f.querySelectorAll(`input[name="${n}"]`).forEach(e => (e.checked = String(e.value) === String(v)));
function paintPhoto() {
  const f = $("#pf"), box = $("#pp");
  if (!f || !box || !me) return;
  const name = f.elements.name?.value || me.name || "Your profile";
  const photo = photoNew === undefined ? (me.photo || "") : (photoNew || "");
  box.innerHTML = avatar({ name, photo }, "lg photo-preview");
  const upload = document.querySelector("[data-act=photo]"), remove = document.querySelector("[data-act=photo-rm]"), status = $("#photo-status");
  if (upload) upload.textContent = photo ? "Replace photo" : "Upload photo";
  if (remove) remove.disabled = !photo;
  if (status) status.textContent = photoNew === null ? "Photo removed — save your profile to apply." : photoNew !== undefined ? "New photo selected — save your profile to apply." : photo ? "Current profile photo" : "No profile photo selected";
  const image = box.querySelector("img");
  if (image) image.addEventListener("error", () => { image.remove(); box.querySelector(".av")?.classList.remove("has-photo"); if (status) status.textContent = "Could not load this photo. Choose another image."; }, { once: true });
}
function applyExtract(f, r) {
  if (!touched.has("profession") && f.elements.profession) f.elements.profession.value = r.profession || "";
  const ev = $("#aievidence"); if (ev) ev.innerHTML = r.profession ? `<small><b>Occupation detected:</b> ${esc(r.profession)} · ${(r.occupation_confidence || 0) >= 0.9 ? "High-confidence phrase match" : "Detected role"}${r.occupation_evidence?.[0]?.text ? ` · evidence: “${esc(r.occupation_evidence[0].text)}”` : ""}</small>` : '<small class="mu">No clear occupation phrase detected yet. The model will not guess.</small>';
  TR.forEach(t => { if (!touched.has(t.k)) setRadio(f, t.k, r.traits[t.k]); if (!touched.has("w_" + t.k)) setRadio(f, "w_" + t.k, r.importance[t.k]); });
  ["smoke", "pets", "wfh", "veg", "nosmoke", "nopets"].forEach(k => { if (!touched.has(k) && f.elements[k]) f.elements[k].checked = !!r.flags[k]; });
}
function paintChips() {
  const f = $("#pf"), box = $("#aichips"); if (!f || !box) return;
  box.innerHTML = chipsHtml(chipsOf(read(f))) || '<span class="mu">Write a few sentences above and your lifestyle will appear here.</span>';
}
async function extractNow() {
  const f = $("#pf"); if (!f) return; const bio = f.elements.bio.value.trim();
  if (bio.length < 8) return paintChips();
  $("#aistat").textContent = "Reading...";
  try { const r = await api("/people/extract", "POST", { bio }); applyExtract(f, r); $("#aistat").textContent = r.engine === "ml" ? "Python ML model" : "Rule-based fallback"; } catch (e) { $("#aistat").textContent = ""; }
  paintChips();
}
function syncCurrencyLabels() { const f=$("#pf"); if(!f) return; const c=currencyForCountry(f.elements.country?.value||"Pakistan"); document.querySelectorAll("[data-currency-label]").forEach(x=>x.textContent=c); }
async function detectCountry(city) { if(!city||city.length<2) return; try { const r=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1&q="+encodeURIComponent(city)); const j=await r.json(), country=j?.[0]?.address?.country; if(!country) return; const f=$("#pf"); if(!f||!f.elements.country) return; const option=[...f.elements.country.options].find(o=>o.text.toLowerCase()===country.toLowerCase()); if(option){const oldCurrency=currencyForCountry(f.elements.country.value),newCurrency=currencyForCountry(option.value);if(oldCurrency!==newCurrency){try{const fx=await fetch("https://open.er-api.com/v6/latest/"+oldCurrency),rates=await fx.json(),rate=Number(rates?.rates?.[newCurrency]);if(rate>0){for(const key of ["min","max"]){const input=f.elements[key];if(input&&input.value!=="")input.value=String(Math.round(Number(input.value)*rate));}}}catch(e){}}f.elements.country.value=option.value;syncCurrencyLabels();priceNow();} } catch(e) {} }
function renderReview() {
  const m = read($("#pf"));
  $("#rv").innerHTML = `<div class="rvw"><b>${esc(m.name || "Your name")}${m.age ? ", " + m.age : ""}</b><br><span class="mu">${esc(m.city || "No city yet")} · ${m.role === "host" ? "Offering" : "Looking for"} a ${(TYPE[m.type] || "place").toLowerCase()} · ${m.beds} bed · ${m.furn ? "furnished" : "unfurnished"}</span>
  <p class="mu">Budget ${money(m.min,m.currency)}-${money(m.max,m.currency)}/mo${m.movein ? " · move-in " + esc(m.movein) : ""} · stay ${ST[m.stay] || "6 months"}</p><p>${m.bio ? esc(m.bio) : '<span class="mu">No description yet. Go back and write a few sentences.</span>'}</p><div>${chipsHtml(chipsOf(m))}</div></div>`;
  tagPreview();
}
function tagPreview() { clearTimeout(timer); timer = setTimeout(async () => { try { const t = await api("/people/tags", "POST", read($("#pf"))); $("#pt").innerHTML = t.length ? chips(t) : '<span class="mu">None yet. Describe yourself to get up to two tags.</span>'; } catch (e) {} }, 200); }

async function loadPlaces() { // areas and campuses/workplaces for the typed city (commute distance feature)
  const f = $("#pf"); if (!f) return; const city = f.elements.city.value.trim(); let L = [];
  try { if (city) L = await api("/places?city=" + encodeURIComponent(city)); } catch (e) {}
  [["area", L.filter(p => p.kind === "area"), "Not set"], ["anchor", L.filter(p => p.kind !== "area"), "None"]].forEach(([n, list, none]) => {
    const sel = f.elements[n]; if (!sel) return; const cur = sel.dataset.v || "";
    sel.innerHTML = `<option value="">${list.length || !city ? none : "No places for this city yet"}</option>` + list.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join(""); sel.value = list.some(p => p.id === cur) ? cur : "";
  });
}
const VERDICT = { below: "below the typical range", fair: "in line with the market", above: "above the typical range" };
async function priceNow() { // AI price check from the rent model
  const f = $("#pf"), box = $("#pricebox"); if (!f || !box) return; const m = read(f); if (!m.city) { box.hidden = true; return; }
  try {
    const p = await api("/people/price", "POST", m);
    box.hidden = false; box.innerHTML = `<b>AI price check</b><br><small>Typical ${(TYPE[m.type] || "place").toLowerCase()} in ${esc(m.city)}: <b>${money(p.low,m.currency)}-${money(p.high,m.currency)}</b> a month (median ${money(p.mid,m.currency)}).${VERDICT[p.verdict] ? ` Your ${m.role === "host" ? "asking rent" : "budget"} is ${VERDICT[p.verdict]}.` : ""}${p.known_city === false ? " Rough estimate: little data for this city." : ""}</small>`;
  } catch (e) { box.hidden = true; }
}
const priceHtml = o => { const p = o.price; return p ? `<div class="pricebox"><b>AI price check</b><br><small>Typical ${o.type} in ${esc(o.city || "this area")}: <b>${money(p.low,o.currency)}-${money(p.high,o.currency)}</b> a month (median ${money(p.mid,o.currency)}).${VERDICT[p.verdict] ? ` This ${o.role === "host" ? "asking rent" : "budget"} is ${VERDICT[p.verdict]}.` : ""}${p.known_city === false ? " Rough estimate: little data for this city." : ""}</small></div>` : ""; };
const distHtml = m => (distText(m) ? `<p class="mu" style="margin:8px 0 0">${esc(distText(m))}</p>` : "");
function banner() {
  const b = $("#banner"); if (!b) return;
  b.innerHTML = me && !me.verified ? `<div class="note vb"><span><b>Verify your email</b> to send requests and messages. We sent a link to ${esc(me.email || "your inbox")}.${devLink ? ` <a href="${esc(devLink)}">Dev mode: verify now</a>` : ""}</span><button class="g sm" data-act="resend">Resend email</button></div>` : "";
}

const LAB_SAMPLES = {
  mixed: "I'm a night owl and usually work until 2 am. I keep shared spaces tidy and need a quiet home to focus, it's a must. Please no smokers. I'm a non-smoker and I work remotely.",
  negation: "I do not smoke and I am not a smoker. I don't mind a little mess, but I rarely invite visitors. I have no pets.",
  occupation: "My brother is a doctor and I hope to become a software engineer one day. I currently study computer science and work part-time as a designer."
};
async function runLabTest() {
  const input = $("#test-bio"), out = $("#test-results"), button = document.querySelector('[data-act="test-run"]');
  if (!input || !out) return;
  const bio = input.value.trim();
  if (bio.length < 8) { toast("Enter at least 8 characters to test.", true); input.focus(); return; }
  if (button) button.disabled = true;
  out.innerHTML = '<div class="sk"></div>';
  const profile = { bio, sleep: 3, clean: 3, guests: 3, noise: 3, smoke: 0, pets: 0, wfh: 0, veg: 0, nosmoke: 0, nopets: 0, profession: "" };
  try {
    const [extraction, tagResponse] = await Promise.all([
      api("/people/extract", "POST", { bio }),
      api("/people/tags", "POST", profile)
    ]);
    const traits = extraction.traits || {}, importance = extraction.importance || {}, flags = extraction.flags || {};
    const traitNames = { sleep: "Sleep schedule", clean: "Cleanliness", guests: "Guests", noise: "Noise" };
    const level = n => ({1:"Low",3:"Balanced / not stated",5:"High"})[n] || "Not returned";
    const traitRows = Object.keys(traitNames).map(k => `<div class="testlab-result-row"><span>${traitNames[k]}</span><b>${level(traits[k])}</b><small class="mu">Importance: ${level(importance[k])}</small></div>`).join("");
    const flagNames = { smoke:"Smoking", pets:"Pets", wfh:"Works remotely", veg:"Vegetarian", nosmoke:"No-smoker preference", nopets:"No-pets preference" };
    const flagRows = Object.keys(flagNames).map(k => `<span class="pill ${flags[k] ? "testlab-flag-on" : ""}">${flagNames[k]}: ${flags[k] ? "Yes" : "No"}</span>`).join("");
    const extractedTags = Array.isArray(extraction.tags) ? extraction.tags : [];
    const profileTags = Array.isArray(tagResponse) ? tagResponse : [];
    const evidence = Array.isArray(extraction.occupation_evidence) ? extraction.occupation_evidence : [];
    out.innerHTML = `<div class="lab-status"><div><b>Analysis completed</b><small class="mu">Extraction engine: ${esc(extraction.engine || "unknown")}</small></div><div><small class="mu">Tag endpoint</small><b>${esc(profileTags.length ? "Returned " + profileTags.length + " tag(s)" : "No confident tags")}</b></div></div>
      <div class="lab-grid">
        <section class="pan"><h3>Lifestyle extraction</h3>${traitRows || '<p class="mu">No trait data returned.</p>'}</section>
        <section class="pan"><h3>Habit and dealbreaker flags</h3><div class="row testlab-flags">${flagRows}</div></section>
        <section class="pan"><h3>Tags from description reader</h3><div class="testlab-tags">${extractedTags.length ? extractedTags.map(t=>`<span class="chip">${esc(t)}</span>`).join("") : '<span class="mu">No tags returned</span>'}</div><small class="mu">Returned by /people/extract</small></section>
        <section class="pan"><h3>Tags from profile tag endpoint</h3><div class="testlab-tags">${profileTags.length ? profileTags.map(t=>`<span class="chip">${esc(t)}</span>`).join("") : '<span class="mu">No tags returned</span>'}</div><small class="mu">Returned by /people/tags using neutral structured defaults</small></section>
      </div>
      <section class="pan testlab-evidence"><h3>Occupation evidence</h3>${evidence.length ? evidence.map(x=>`<div class="testlab-result-row"><b>${esc(x.label || "Role")}</b><small>${esc(x.text || "")}</small><small class="mu">Phrase evidence: ${Math.round((Number(x.confidence)||0)*100)}% (not a calibrated probability)</small></div>`).join("") : '<p class="mu">No explicit occupation evidence returned. This is preferable to guessing from a relative or future aspiration.</p>'}</section>
      <p class="mu testlab-disclaimer">This workspace displays actual responses from the currently connected engine. It does not claim model accuracy or mark a case as passed merely because an endpoint responded. Compare outputs against the description and use edge cases to identify regressions.</p>`;
  } catch (error) {
    out.innerHTML = `<div class="note"><b>Test request failed</b><p>${esc(error.message || "Unable to reach the analysis endpoints.")}</p></div>`;
  } finally { if (button) button.disabled = false; }
}

function go() {
  clearInterval(poll); const [p, a] = route(); document.body.className = me ? "in" : "out"; nav(); banner();
  Promise.resolve(views[p](a)).catch(x => { app.innerHTML = `<div class="empty"><b>Something went wrong</b><p class="mu">${esc(x.message)}</p></div>`; });
}
addEventListener("hashchange", go);
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]");
  if (!b) { const c = e.target.closest("[data-go]"); if (c) location.hash = c.dataset.go; return; }
  const a = b.dataset.act, id = b.dataset.id;
  try {
    if (a === "test-run") { e.preventDefault(); return runLabTest(); }
    if (a === "test-sample") { e.preventDefault(); const input = $("#test-bio"); if (input) { input.value = LAB_SAMPLES[b.dataset.sample] || ""; const count = $("#test-count"); if (count) count.textContent = input.value.length + " / 1000"; } return; }
    if (a === "theme") { e.preventDefault(); setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); return; }
    if (a === "mode") { e.preventDefault(); mode = b.dataset.m || (mode === "login" ? "signup" : "login"); return go(); }
    if (a === "out") { e.preventDefault(); setToken(null); disconnect(); me = null; B = { req: 0, msg: 0 }; location.hash = ""; return go(); }
    if (a === "resend") { const r = await api("/auth/resend", "POST"); devLink = r.devLink || devLink; banner(); return toast(r.already ? "Your email is already verified." : "Verification email sent."); }
    if (a === "photo") return $("#pf-file").click();
    if (a === "photo-rm") { photoNew = null; const input = $("#pf-file"); if (input) input.value = ""; return paintPhoto(); }
    if (a === "starter") { const t = $("#pf").elements.bio; t.value = (t.value.trim() + " " + b.dataset.t).trim().slice(0, 500); return extractNow(); }
    if (a === "cmp") { const p = $("#cmp"), open = p.hidden; p.hidden = !open; b.setAttribute("aria-expanded", open); b.textContent = open ? "Hide comparison" : "Compare lifestyle with you"; if (open) p.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
    if (a === "next") { if (step === 0 && !$("#pf").reportValidity()) return; step++; return show(); }
    if (a === "back") { step--; return show(); }
    if (a === "conn") { await api("/requests", "POST", { to: id }); toast("Request sent"); return go(); }
    if (a === "acc" || a === "dec") { await api(`/requests/${id}/respond`, "POST", { action: a === "acc" ? "accept" : "decline" }); toast(a === "acc" ? "Connected. You can now message them." : "Request declined"); await badges(); return go(); }
    if (a === "save") { const r = await api(`/people/${id}/save`, "POST"); toast(r.saved ? "Saved" : "Removed from saved"); if (route()[0] === "u") return go(); b.classList.toggle("on", r.saved); b.setAttribute("aria-pressed", r.saved); }
    if (a === "feedback") { const value = b.classList.contains("selected") ? "" : b.dataset.value; b.disabled = true; try { const r = await api(`/people/${id}/feedback`, "POST", { value }); toast(r.message); return load(); } finally { b.disabled = false; } }
    if (a === "block") { if (!confirm("Block this person? You will no longer see each other.")) return; await api(`/people/${id}/block`, "POST"); toast("Blocked"); to("discover"); }
    if (a === "report") { const reason = prompt("What is the problem? (spam, fake profile, harassment...)"); if (!reason) return; await api(`/people/${id}/report`, "POST", { reason }); toast("Report sent to the moderators"); }
  } catch (err) { toast(err.message, true); }
});
document.addEventListener("input", e => {
  if (e.target.id === "cl-search") {
    const id = route()[1];
    const host = $("#cl-items");
    if (host) {
      const q = e.target.value.trim().toLowerCase();
      const shown = convos.filter(x => !q || `${x.user.name || ""} ${x.last?.text || ""}`.toLowerCase().includes(q));
      host.innerHTML = shown.map(x => `<a class="ci ${Number(id) === Number(x.user.id) ? "on" : ""}" href="#chat/${x.user.id}">${avatar(x.user, "sm")}<div class="ci-copy"><b>${esc(x.user.name)}</b><small class="mu">${esc(x.last?.text || "You are connected · say hello")}</small></div><div class="ci-meta">${x.unread ? `<em class="bd">${x.unread}</em>` : ""}<small class="mu">${esc(x.last?.at ? time(x.last.at) : "")}</small></div></a>`).join("") || `<p class="mu cl-empty">${q ? "No conversations match your search." : "No connections yet."}</p>`;
    }
    return;
  }
  if (e.target.id === "test-bio") { const count = $("#test-count"); if (count) count.textContent = e.target.value.length + " / 1000"; return; }
  const f = e.target.form; if (!f) return;
  if (f.id === "fl") { F = Object.fromEntries([...new FormData(f)].filter(([, v]) => v)); F.sort = F.sort || "match"; clearTimeout(timer); timer = setTimeout(load, 250); }
  if (f.id === "pf") {
    const n = e.target.name; if (e.target.tagName === "SELECT") e.target.dataset.v = e.target.value;
    if (n === "name") paintPhoto();
    if (n === "country") syncCurrencyLabels();
    if (n === "city") { clearTimeout(ct); ct = setTimeout(() => { loadPlaces(); detectCountry(e.target.value.trim()); priceNow(); }, 650); }
    if (["type", "beds", "furn", "min", "max", "area", "role"].includes(n)) { clearTimeout(pt); pt = setTimeout(priceNow, 450); }
    if (n === "bio") { clearTimeout(xt); xt = setTimeout(extractNow, 500); } else if (n) { touched.add(n); if (step === 2) paintChips(); }
  }
  if (f.id === "mf" && Date.now() - lastTyping > 1500) { lastTyping = Date.now(); wsSend({ type: "typing", to: +f.dataset.to }); }
});
document.addEventListener("change", async e => {
  if (e.target.form?.id === "pf" && e.target.name === "country") syncCurrencyLabels();
  if (e.target.form?.id === "pf" && e.target.name === "gender") { const pref=e.target.form.elements.gender_preference; if(pref && !pref.dataset.custom) pref.value=e.target.value || "any"; }
  if (e.target.form?.id === "pf" && e.target.name === "gender_preference") e.target.dataset.custom="1";
  if (e.target.id !== "pf-file") return; const file = e.target.files[0]; if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10e6) return toast("Choose a JPG, PNG or WebP image under 10 MB.", true);
  let r;
  try { r = await openCropper(file); } catch (err) { r = undefined; }
  e.target.value = "";
  if (r === undefined) toast("Could not read that image.", true);
  else if (r) { photoNew = r; paintPhoto(); }
});
document.addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target, err = $("#err");
  try {
    if (f.id === "af") {
      const d = Object.fromEntries(new FormData(f));
      if (mode === "forgot") { const r = await api("/auth/forgot", "POST", d); err.style.color = "var(--pr)"; err.innerHTML = esc(r.notice || "If that email has an account, a reset link is on its way.") + (r.devLink ? ` <a href="${esc(r.devLink)}">Dev mode: open reset link</a>` : ""); return; }
      const r = await api("/auth/" + mode, "POST", d); setToken(r.token); me = r.user; devLink = r.devLink || ""; connect(); await badges(); return to(me.done ? "home" : "profile");
    }
    if (f.id === "rf") { await api("/auth/reset", "POST", { token: f.dataset.token, password: f.elements.password.value }); toast("Password updated. Please log in."); setToken(null); disconnect(); me = null; mode = "login"; location.hash = ""; return go(); }
    if (f.id === "pf") { if (step < STEPS - 1) { step++; return show(); } const body = read(f); if (photoNew !== undefined) body.photo = photoNew || ""; me = await api("/people/me", "PUT", body); photoNew = undefined; toast("Profile saved"); return to("home"); }
    if (f.id === "mf") { const i = f.elements.text, t = f.dataset.to; const r = await api("/messages/" + t, "POST", { text: i.value }); i.value = ""; if (r.warning) toast(r.warning); await convoList(t); await thread(+t, true); }
  } catch (x) { if (err) { err.style.color = ""; err.textContent = x.message; } toast(x.message, true); }
});
onEvent(async e => { // live events from the WebSocket
  if (!me) return; const [p, a] = route();
  if (e.type === "open" || e.type === "close") { const st = $("#connection-status"); if (st) st.textContent = e.type === "open" ? "Live connection" : "Reconnecting · messages will sync"; }
  if (e.type === "message") {
    const ty = $("#ty"); if (ty) ty.hidden = true;
    if (p === "chat" && +a === e.message.from) { await convoList(a); await thread(+a, true); } else { toast(`New message from ${e.from.name}`); badges(); if (p === "chat") convoList(a); }
  }
  if (e.type === "typing" && p === "chat" && +a === e.from) { const ty = $("#ty"); if (ty) { ty.hidden = false; clearTimeout(typingT); typingT = setTimeout(() => (ty.hidden = true), 3000); } }
  if (e.type === "read" && p === "chat" && +a === e.by) thread(+a, true);
  if (e.type === "request") { toast(`${e.from.name} sent you a connection request`); badges(); if (p === "requests") go(); }
  if (e.type === "accepted" || e.type === "declined") { toast(e.type === "accepted" ? `${e.by.name} accepted your request. You can message them now.` : `${e.by.name} declined your request.`); badges(); if (p === "requests" || (p === "u" && +a === e.by.id)) go(); }
});
setInterval(() => { if (me && !document.hidden) badges(); }, 30000);
initTheme();
(async () => { if (token()) { try { me = await api("/auth/me"); await badges(); } catch (e) { me = null; } } if (me) connect(); go(); })();
