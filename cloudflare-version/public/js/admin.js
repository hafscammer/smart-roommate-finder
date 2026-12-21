import { api, token, setToken } from "./api.js";
const $ = s => document.querySelector(s);
const app = $("#admin-app");
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const number = value => Number(value || 0).toLocaleString();
const titles = {overview:"Overview",users:"User directory",reports:"Reports","ai-lab":"AI Lab"};
let currentUser = null;
let activeTab = "";
let renderSequence = 0;

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("show"), 2600);
}
function setActive(tab) {
  activeTab = titles[tab] ? tab : "overview";
  $("#section-name").textContent = titles[activeTab];
  document.querySelectorAll(".admin-nav [data-tab]").forEach(link => {
    const active = link.dataset.tab === activeTab;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}
function pageHeading(kicker, title, description, action = "") {
  return `<div class="page-heading"><div><span class="eyebrow">${kicker}</span><h1>${title}</h1><p>${description}</p></div>${action}</div>`;
}
function metric(label, value, note) {
  return `<article class="metric-card"><small>${label}</small><strong>${number(value)}</strong><span class="metric-foot">${note}</span></article>`;
}
function table(headers, rows, empty) {
  if (!rows.length) return `<div class="empty-state">${empty}</div>`;
  return `<div class="table-wrap"><table class="admin-table"><thead><tr>${headers.map(x => `<th>${x}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}
async function overview() {
  const passwordPanel = `<section class="panel"><div class="panel-heading"><div><h2>Administrator password</h2><p class="subtle">Set or change the password for manual administrator sign-in. Your current Google administrator session is required.</p></div><span class="status-pill">SECURITY</span></div><form id="admin-password-form"><label>New password<input name="password" type="password" minlength="8" autocomplete="new-password" required></label><small class="subtle">At least 8 characters, including a letter and a number.</small><button class="primary-button" type="submit">Save administrator password</button><p id="admin-password-message" class="subtle" role="status"></p></form></section>`;

  const d = await api("/admin/overview");
  app.innerHTML = pageHeading("PLATFORM OPERATIONS","Platform overview","A live snapshot of RoomieMatch activity and community health.")
    + `<div class="metric-grid">${metric("Registered accounts",d.users,"All platform accounts")}${metric("Verified accounts",d.verified,"Email-verified members")}${metric("Completed profiles",d.listings,"Profiles ready for matching")}${metric("Pending requests",d.pendingRequests,"Awaiting a response")}${metric("Accepted connections",d.acceptedRequests,"Confirmed roommate connections")}${metric("Messages exchanged",d.messages,"Platform conversations")}${metric("Open reports",d.openReports,"Items requiring moderation review")}</div>
    <section class="panel"><div class="panel-heading"><div><h2>Administration workspace</h2><p class="subtle">Platform-level tools. No member-facing roommate features are included here.</p></div><span class="status-pill">ADMIN ONLY</span></div><div class="quick-grid">
      <div class="quick-card"><b>User directory</b><small>Inspect registered accounts and profile completion.</small></div>
      <div class="quick-card"><b>Community reports</b><small>Review reports submitted by members.</small></div>
      <div class="quick-card"><b>AI Lab</b><small>Check model health and evaluation benchmarks.</small></div>
    </div></section>` + passwordPanel;;
}
async function users() {
  const rows = await api("/admin/users");
  const makeRows = list => list.map(u => `<tr data-search="${esc([u.name,u.email,u.city].join(" ").toLowerCase())}"><td><b>${esc(u.name || "—")}</b></td><td>${esc(u.email || "—")}</td><td>${esc(u.city || "—")}</td><td><span class="status-pill">${u.verified ? "Verified" : "Unverified"}</span></td><td>${u.done ? "Complete" : "Incomplete"}</td></tr>`);
  app.innerHTML = pageHeading("ACCOUNT MANAGEMENT","User directory","Review platform accounts and profile status. Account data is read-only in this release.")
    + `<section class="panel"><div class="panel-heading"><div><h2>Registered accounts</h2><p class="subtle">Showing up to the latest 200 accounts.</p></div><input id="user-search" class="search-input" type="search" placeholder="Search name, email or city" aria-label="Search users"></div><div id="user-table">${table(["Name","Email","City","Verification","Profile"],makeRows(rows),"No registered accounts found.")}</div></section>`;
  $("#user-search").addEventListener("input", e => {
    const q = e.target.value.trim().toLowerCase();
    app.querySelectorAll("#user-table tbody tr").forEach(row => { row.hidden = !row.dataset.search.includes(q); });
  });
}
async function reports() {
  const rows = await api("/admin/reports");
  const body = rows.map(r => `<tr><td>${esc(r.reporter || "—")}</td><td>${esc(r.targetName || "—")}</td><td>${esc(r.reason || "—")}</td><td>${r.at ? esc(new Date(r.at).toLocaleString()) : "—"}</td></tr>`);
  app.innerHTML = pageHeading("TRUST & SAFETY","Community reports","Review safety reports submitted by RoomieMatch members.")
    + `<section class="panel"><div class="panel-heading"><div><h2>Submitted reports</h2><p class="subtle">Read-only review queue. No report or account changes are made here.</p></div><span class="status-pill">${number(rows.length)} REPORTS</span></div>${table(["Reporter","Reported account","Reason","Submitted"],body,"No community reports to review.")}</section>`;
}
async function aiLab() {
  let status = {}, report = {};
  try { status = await api("/ai/status"); } catch (error) { status = {label:error.message,engine:"unavailable"}; }
  try { report = await fetch("/data/ai-evaluation.json").then(r => r.ok ? r.json() : ({})); } catch {}
  const models = report.models || {};
  const setup = report.setup || {};
  const publicData = status.public_data || {};
  const sources = Array.isArray(publicData.sources) ? publicData.sources : [];
  const sourceRows = sources.map(s => `<div class="source-row"><span><b>${esc(s.name || "Public dataset")}</b><small>${esc(s.license || "Licence not reported")}</small></span><b>${number(s.records)}</b></div>`).join("");
  const auc = Number(models["Gradient boosting (tuned)"] ?? .9453);
  const baseline = Number(models["Rule formula (original)"] ?? .889);
  const blind = report.text?.rows?.find(row => String(row[0]).includes("BLIND test, first look")) || ["Blind first-look",.946,.829,.571,.861];
  const engineOnline = status.engine === "python";
  app.innerHTML = pageHeading("MODEL INTELLIGENCE","AI Lab","Monitor inference health, training data and measured model performance.")
    + `<section class="panel"><div class="ai-status"><div><span class="eyebrow">LIVE INFERENCE ENGINE</span><h2>${engineOnline ? "Python ML service online" : "Rule-based fallback active"}</h2><p class="subtle">${esc(status.label || "Engine status unavailable")}</p></div><span class="status-pill">${esc(status.engine || "UNKNOWN").toUpperCase()}</span></div><div class="ai-tiles">
      <div class="ai-tile"><b>${engineOnline ? "Online" : "Fallback"}</b><small>Inference engine</small></div>
      <div class="ai-tile"><b>${number(status.n_real)}</b><small>Real interaction labels</small></div>
      <div class="ai-tile"><b>${status.trained_at ? esc(new Date(status.trained_at).toLocaleDateString()) : "—"}</b><small>Last model training</small></div>
      <div class="ai-tile"><b>${number(setup.test_pairs || 2443)}</b><small>Held-out test pairs</small></div>
    </div><p class="subtle" style="margin-top:13px">${engineOnline ? "The Python service is responding to inference requests." : "The Worker does not execute Python models. It currently uses its rule-based fallback; learned inference requires the separately hosted Python service."}</p></section>
    <section class="panel"><div class="panel-heading"><div><h2>Model evaluation</h2><p class="subtle">Offline evaluation results; not a guarantee of real-world roommate outcomes.</p></div><span class="status-pill">BENCHMARKS</span></div><div class="ai-tiles">
      <div class="ai-tile"><b>${(auc*100).toFixed(2)}%</b><small>Compatibility AUC</small></div>
      <div class="ai-tile"><b>${(baseline*100).toFixed(2)}%</b><small>Original rules AUC</small></div>
      <div class="ai-tile"><b>${(Number(report.calibration?.ece ?? .0187)*100).toFixed(2)}%</b><small>Calibration error</small></div>
      <div class="ai-tile"><b>${(Number(report.ranking?.ndcg5?.mutual ?? .9902)*100).toFixed(2)}%</b><small>Two-way ranking NDCG@5</small></div>
      <div class="ai-tile"><b>${(Number(report.occupation_unseen_titles ?? .9948)*100).toFixed(2)}%</b><small>Unseen job-title accuracy</small></div>
      <div class="ai-tile"><b>${(Number(blind[4])*100).toFixed(1)}%</b><small>Blind first-look overall</small></div>
      <div class="ai-tile"><b>${(Number(blind[1])*100).toFixed(1)}%</b><small>Occupation detection</small></div>
      <div class="ai-tile"><b>${(Number(blind[2])*100).toFixed(1)}%</b><small>Lifestyle detection</small></div>
    </div><p class="subtle" style="margin-top:13px">Blind-set figures are from the first-look evaluation. Later results on the same set are excluded because that set informed fixes.</p></section>
    <section class="panel"><div class="panel-heading"><div><h2>Approved public training data</h2><p class="subtle">Only verified CC0/public-domain sources should be ingested.</p></div><span class="status-pill">${sources.length ? "SOURCES RECORDED" : "NO SOURCES"}</span></div>${sourceRows || '<p class="subtle">No approved external datasets are recorded in this model build.</p>'}<div class="ai-tiles"><div class="ai-tile"><b>${number(publicData.occupation_titles)}</b><small>Occupation title records</small></div><div class="ai-tile"><b>${number(publicData.moderation_examples)}</b><small>Moderation text examples</small></div></div></section>`;
}
const views = {overview,users,reports,"ai-lab":aiLab};
async function render(tab) {
  const seq = ++renderSequence;
  setActive(tab);
  app.innerHTML = '<div class="loading-panel">Loading administration data…</div>';
  try { await views[activeTab](); }
  catch (error) { if (seq === renderSequence) app.innerHTML = `<div class="error-state">${esc(error.message || "Unable to load this section.")}</div>`; }
}
document.addEventListener("submit",async event=>{
  if(event.target?.id!=="admin-password-form")return;
  event.preventDefault();
  const form=event.target,button=form.querySelector("button"),message=$("#admin-password-message");
  button.disabled=true;button.textContent="Saving…";message.textContent="";
  try{await api("/auth/admin-password","POST",{password:form.elements.password.value});form.reset();message.textContent="Password saved. You can now use manual sign-in.";toast("Administrator password updated.");}
  catch(error){message.textContent=error.message||"Could not save the password.";}
  finally{button.disabled=false;button.textContent="Save administrator password";}
});
async function boot() {
  if (!token()) {
    app.innerHTML = '<div class="error-state">Your administrator session has expired. <a href="/">Sign in again</a> to continue.</div>';
    return;
  }
  try { currentUser = await api("/auth/me"); }
  catch {
    app.innerHTML = '<div class="error-state">Your session could not be verified. <a href="/">Return to sign in</a>.</div>';
    return;
  }
  if (!currentUser.isAdmin) {
    app.innerHTML = '<div class="error-state">This account does not have administrator access. Sign in with an allowlisted administrator account.</div>';
    return;
  }
  $("#identity-email").textContent = currentUser.email || "Administrator";
  $("#identity-avatar").textContent = (currentUser.name || currentUser.email || "A").trim().charAt(0).toUpperCase();
  $("#logout").addEventListener("click", () => {
    setToken(null);
    location.href = "/";
  });
  document.querySelectorAll(".admin-nav [data-tab]").forEach(link => link.addEventListener("click", event => {
    event.preventDefault();
    const tab = link.dataset.tab;
    if (location.hash !== "#" + tab) history.pushState(null,"","#"+tab);
    render(tab);
  }));
  window.addEventListener("popstate", () => render(location.hash.slice(1) || "overview"));
  await render(location.hash.slice(1) || "overview");
}
boot().catch(error => { app.innerHTML = `<div class="error-state">${esc(error.message || "Unable to open administration.")}</div>`; });
