import { api, token, setToken } from "./api.js";
import { registerAdminExtras } from "./admin-extra.js";
const $ = s => document.querySelector(s);
const app = $("#admin-app");
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const number = value => Number(value || 0).toLocaleString();
const titles = {overview:"Overview",users:"User directory",reports:"Reports",cms:"Content management",analytics:"Business reports",exports:"Exports & backups",audit:"Audit log","ai-lab":"AI Lab"};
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
  const d = await api("/admin/overview");
  app.innerHTML = pageHeading("PLATFORM OPERATIONS","Platform overview","A live snapshot of RoomieMatch activity and community health.")
    + `<div class="metric-grid">${metric("Registered accounts",d.users,"All platform accounts")}${metric("Google-verified accounts",d.verified,"Google email verification completed")}${metric("Completed profiles",d.listings,"Profiles ready for matching")}${metric("Pending requests",d.pendingRequests,"Awaiting a response")}${metric("Accepted connections",d.acceptedRequests,"Confirmed roommate connections")}${metric("Open reports",d.openReports,"Items requiring moderation review")}${metric("Suspended accounts",d.suspended,"Accounts restricted by administrators")}}</div>
    <section class="panel"><div class="panel-heading"><div><h2>Administration workspace</h2><p class="subtle">Platform-level tools. No member-facing roommate features are included here.</p></div><span class="status-pill">ADMIN ONLY</span></div><div class="quick-grid">
      <div class="quick-card"><b>User directory</b><small>Inspect registered accounts and profile completion.</small></div>
      <div class="quick-card"><b>Community reports</b><small>Review reports submitted by members.</small></div>
      <div class="quick-card"><b>AI Lab</b><small>Check model health and evaluation benchmarks.</small></div>
    </div></section>`;
}
async function users() {
  const rows = await api("/admin/users");
  const makeRows = list => list.map(u => `<tr data-search="${esc([u.name,u.email,u.city].join(" ").toLowerCase())}"><td><b>${esc(u.name || "—")}</b></td><td>${esc(u.email || "—")}</td><td>${esc(u.city || "—")}</td><td>${esc(u.phone||"—")}</td><td><span class="status-pill">${u.verified ? "Google verified" : "Unverified"}</span></td><td>${u.done ? "Complete" : "Incomplete"}</td><td>${u.publicListing ? "Public listing" : "Hidden"}</td><td>${u.suspended ? "Suspended" : "Active"}${u.suspensionReason ? `<small>${esc(u.suspensionReason)}</small>` : ""}</td><td><button type="button" class="admin-action" data-admin-action="${u.suspended ? "restore" : "suspend"}" data-id="${u.id}">${u.suspended ? "Restore" : "Suspend"}</button> <button type="button" class="admin-action" data-admin-action="${u.publicListing ? "hide-listing" : "show-listing"}" data-id="${u.id}">${u.publicListing ? "Hide listing" : "Publish listing"}</button> <button type="button" class="admin-action danger" data-admin-action="delete" data-id="${u.id}">Delete</button></td></tr>`);
  app.innerHTML = pageHeading("ACCOUNT MANAGEMENT","User directory","Search members, inspect public listing status, suspend unsafe accounts or erase member data.")
    + `<section class="panel"><div class="panel-heading"><div><h2>Registered accounts</h2><p class="subtle">Showing up to the latest 1,000 accounts.</p></div><input id="user-search" class="search-input" type="search" placeholder="Search name, email or city" aria-label="Search users"></div><div id="user-table">${table(["Name","Email","City","Phone (masked)","Google","Profile","Visibility","Status","Actions"],makeRows(rows),"No registered accounts found.")}</div></section>`;
  $("#user-search").addEventListener("input", e => {
    const q = e.target.value.trim().toLowerCase();
    app.querySelectorAll("#user-table tbody tr").forEach(row => { row.hidden = !row.dataset.search.includes(q); });
  });
}
async function reports() {
  const rows=await api("/admin/reports");
  const body=rows.map(r=>`<tr><td>${esc(r.reporter||"—")}</td><td>${esc(r.targetName||"—")}</td><td>${esc(r.reason||"—")}<small>${esc(r.description||r.details||r.message||"")}</small></td><td>${r.at?esc(new Date(r.at).toLocaleString()):"—"}</td><td><select aria-label="Report status" id="report-status-${r.id}"><option value="open" ${r.status==="open"?"selected":""}>Open</option><option value="resolved" ${r.status==="resolved"?"selected":""}>Resolved</option><option value="dismissed" ${r.status==="dismissed"?"selected":""}>Dismissed</option></select><input id="report-note-${r.id}" aria-label="Moderation note" maxlength="500" placeholder="Moderation note" value="${esc(r.resolution||"")}"><button type="button" class="admin-action" data-report-save="${r.id}">Save</button></td></tr>`);
  app.innerHTML=pageHeading("TRUST & SAFETY","Community reports","Triage reports, record moderation decisions and preserve a review trail.")
   + `<section class="panel"><div class="panel-heading"><div><h2>Submitted reports</h2><p class="subtle">Set a report to open, resolved or dismissed. Decisions are recorded in the admin audit log.</p></div><span class="status-pill">${number(rows.filter(r=>r.status==="open").length)} OPEN</span></div>${table(["Reporter","Reported account","Reason & details","Submitted","Moderation"],body,"No community reports to review.")}</section>`;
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
  const auc = Number.isFinite(Number(models["Gradient boosting (tuned)"])) ? Number(models["Gradient boosting (tuned)"]) : null;
  const baseline = Number.isFinite(Number(models["Rule formula (original)"])) ? Number(models["Rule formula (original)"]) : null;
  const blind = report.text?.rows?.find(row => String(row[0]).includes("BLIND test, first look")) || null;
  const engineOnline = status.engine === "python";
  app.innerHTML = pageHeading("MODEL INTELLIGENCE","AI Lab","Monitor inference health, training data and measured model performance.")
    + `<section class="panel"><div class="ai-status"><div><span class="eyebrow">LIVE INFERENCE ENGINE</span><h2>${engineOnline ? "Python ML service online" : "Rule-based fallback active"}</h2><p class="subtle">${esc(status.label || "Engine status unavailable")}</p></div><span class="status-pill">${esc(status.engine || "UNKNOWN").toUpperCase()}</span></div><div class="ai-tiles">
      <div class="ai-tile"><b>${engineOnline ? "Online" : "Fallback"}</b><small>Inference engine</small></div>
      <div class="ai-tile"><b>${number(status.n_real)}</b><small>Real interaction labels</small></div>
      <div class="ai-tile"><b>${status.trained_at ? esc(new Date(status.trained_at).toLocaleDateString()) : "—"}</b><small>Last model training</small></div>
      <div class="ai-tile"><b>${number(setup.test_pairs)}</b><small>Held-out test pairs</small></div>
    </div><p class="subtle" style="margin-top:13px">${engineOnline ? "The Python service is responding to inference requests." : "The Worker does not execute Python models. It currently uses its rule-based fallback; learned inference requires the separately hosted Python service."}</p></section>
    <section class="panel"><div class="panel-heading"><div><h2>Model evaluation</h2><p class="subtle">Offline evaluation results; not a guarantee of real-world roommate outcomes.</p></div><span class="status-pill">BENCHMARKS</span></div><div class="ai-tiles">
      <div class="ai-tile"><b>${auc===null?"—":(auc*100).toFixed(2)+"%"}</b><small>Compatibility AUC</small></div>
      <div class="ai-tile"><b>${baseline===null?"—":(baseline*100).toFixed(2)+"%"}</b><small>Original rules AUC</small></div>
      <div class="ai-tile"><b>${Number.isFinite(Number(report.calibration?.ece))?(Number(report.calibration.ece)*100).toFixed(2)+"%":"—"}</b><small>Calibration error</small></div>
      <div class="ai-tile"><b>${Number.isFinite(Number(report.ranking?.ndcg5?.mutual))?(Number(report.ranking.ndcg5.mutual)*100).toFixed(2)+"%":"—"}</b><small>Two-way ranking NDCG@5</small></div>
      <div class="ai-tile"><b>${Number.isFinite(Number(report.occupation_unseen_titles))?(Number(report.occupation_unseen_titles)*100).toFixed(2)+"%":"—"}</b><small>Unseen job-title accuracy</small></div>
      <div class="ai-tile"><b>${blind?(Number(blind[4])*100).toFixed(1)+"%":"—"}</b><small>Blind first-look overall</small></div>
      <div class="ai-tile"><b>${blind?(Number(blind[1])*100).toFixed(1)+"%":"—"}</b><small>Occupation detection</small></div>
      <div class="ai-tile"><b>${blind?(Number(blind[2])*100).toFixed(1)+"%":"—"}</b><small>Lifestyle detection</small></div>
    </div><p class="subtle" style="margin-top:13px">Blind-set figures are from the first-look evaluation. Later results on the same set are excluded because that set informed fixes.</p></section>
    <section class="panel"><div class="panel-heading"><div><h2>Approved public training data</h2><p class="subtle">Only verified CC0/public-domain sources should be ingested.</p></div><span class="status-pill">${sources.length ? "SOURCES RECORDED" : "NO SOURCES"}</span></div>${sourceRows || '<p class="subtle">No approved external datasets are recorded in this model build.</p>'}<div class="ai-tiles"><div class="ai-tile"><b>${number(publicData.occupation_titles)}</b><small>Occupation title records</small></div><div class="ai-tile"><b>${number(publicData.moderation_examples)}</b><small>Moderation text examples</small></div></div></section>`;
}
async function auditLog(){
 const params=new URLSearchParams(location.search);
 const days=Math.min(30,Math.max(1,Number(params.get("auditDays"))||1));
 const kind=params.get("auditType")==="report"?"report":"all";
 const rows=await api("/admin/audit?days="+days+"&type="+kind);
 const body=rows.map(r=>`<tr><td>${r.created_at?esc(new Date(r.created_at).toLocaleString()):"—"}</td><td>${esc(r.actor_email)}</td><td><span class="status-pill">${esc(r.action)}</span></td><td>${esc(r.target_type)} #${esc(r.target_id??"—")}</td><td>${esc(r.detail||"—")}</td></tr>`);
 app.innerHTML=pageHeading("ACCOUNTABILITY","Admin audit log","Review platform moderation and administrative actions. The default view shows the last 24 hours; records are automatically deleted after 30 days.")
  +`<section class="panel"><div class="admin-audit-filters"><label>Time range<select id="audit-days"><option value="1" ${days===1?"selected":""}>Last 24 hours</option><option value="7" ${days===7?"selected":""}>Last 7 days</option><option value="30" ${days===30?"selected":""}>Last 30 days</option></select></label><label>Activity<select id="audit-type"><option value="all" ${kind==="all"?"selected":""}>All activity</option><option value="report" ${kind==="report"?"selected":""}>Reports only</option></select></label></div>${table(["Time","Actor","Action","Target","Details"],body,"No activity found in this period.")}</section>`;
 $("#audit-days").addEventListener("change",()=>{const q=new URLSearchParams(location.search);q.set("auditDays",$("#audit-days").value);q.set("auditType",$("#audit-type").value);history.replaceState(null,"",location.pathname+"#audit?"+q.toString());render("audit");});
 $("#audit-type").addEventListener("change",()=>{const q=new URLSearchParams(location.search);q.set("auditDays",$("#audit-days").value);q.set("auditType",$("#audit-type").value);history.replaceState(null,"",location.pathname+"#audit?"+q.toString());render("audit");});
}
const views = {overview,users,reports,audit:auditLog,"ai-lab":aiLab};
registerAdminExtras({views,api,toast,render:tab=>render(tab),pageHeading,table,metric,number,esc,$});
document.addEventListener("click",async event=>{
 const action=event.target.closest("[data-admin-action]");
 if(action){
  const id=Number(action.dataset.id),kind=action.dataset.adminAction;
  try{
   if(kind==="delete"&&!confirm("Permanently erase this member's profile and associated messages, requests and feedback? Reports will be retained with deleted-user references."))return;
   let reason="";
   if(kind==="suspend"){const entered=prompt("Reason for suspending this account:");if(entered===null)return;reason=entered.trim()||"Policy review";}
   await (kind==="delete"?api("/admin/users/"+id,"DELETE"):api("/admin/users/"+id+"/"+kind,"POST",{reason}));
   toast(kind==="delete"?"Member data deleted":kind==="suspend"?"Account suspended":kind==="restore"?"Account restored":kind==="hide-listing"?"Public listing hidden":"Public listing published");
   await render("users");
  }catch(error){toast(error.message||"Admin action failed");}
  return;
 }
 const saveReport=event.target.closest("[data-report-save]");
 if(saveReport){
  const id=Number(saveReport.dataset.reportSave),status=$("#report-status-"+id)?.value||"open",resolution=$("#report-note-"+id)?.value||"";
  try{await api("/admin/reports/"+id,"POST",{status,resolution});toast("Report updated");await render("reports");}
  catch(error){toast(error.message||"Could not update report");}
 }
});
async function render(tab) {
  const seq = ++renderSequence;
  setActive(tab);
  app.innerHTML = '<div class="loading-panel">Loading administration data…</div>';
  try { await views[activeTab](); }
  catch (error) { if (seq === renderSequence) app.innerHTML = `<div class="error-state">${esc(error.message || "Unable to load this section.")}</div>`; }
}
async function endSessionAndShowLogin(){
  const links=app.querySelectorAll("[data-admin-signin]");
  links.forEach(x=>{x.setAttribute("aria-disabled","true");x.textContent="Ending session…";});
  try{
    const response=await fetch("/api/auth/logout",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:"{}"});
    if(!response.ok)throw new Error("The current session could not be ended. Please retry.");
    try{localStorage.removeItem("rm_token");}catch{}
    location.replace("/#auth");
  }catch(error){
    links.forEach(x=>{x.removeAttribute("aria-disabled");x.textContent="Try signing in again";});
    const note=$("#admin-session-error");if(note)note.textContent=error.message||"Could not end the current session. Check your connection and retry.";
  }
}
async function showSignInGate(message){
 app.innerHTML=`<div class="error-state"><p>${message}</p><p id="admin-session-error" role="alert"></p><a href="/#auth" data-admin-signin class="admin-action">Sign in again</a></div>`;
 app.querySelector("[data-admin-signin]").addEventListener("click",event=>{event.preventDefault();endSessionAndShowLogin();});
}
async function boot() {
  if (!token()) { await showSignInGate("Your administrator session has expired."); return; }
  try { currentUser = await api("/auth/me"); }
  catch { await showSignInGate("Your session could not be verified."); return; }
  if (!currentUser.isAdmin) { await showSignInGate("This account does not have administrator access. End this session to sign in with another account."); return; }
  $("#identity-email").textContent = currentUser.email || "Administrator";
  $("#identity-avatar").textContent = (currentUser.name || currentUser.email || "A").trim().charAt(0).toUpperCase();
  $("#logout").addEventListener("click", async () => {
    await endSessionAndShowLogin();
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
