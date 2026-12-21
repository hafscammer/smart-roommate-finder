import { api, token, setToken } from "./api.js";
import { esc, ic, TYPE, IMP, TR, snap, hue, avatar, chips, ring, seg, tog, complete, card, chipsOf, chipsHtml, cmpPanel, distText } from "./components.js";
import { connect, disconnect, onEvent, send as wsSend, live as wsLive } from "./ws.js";
import { openCropper } from "./crop.js";
const $ = s => document.querySelector(s), app = $("#app"), side = $("#side");
let me = null, lastExtract = null, routeSeq = 0, F = { sort: "match" }, mode = "login", timer, poll, step = 0, lastTh = "", convos = [], B = { req: 0, msg: 0 }, AIS = null, touched = new Set(), xt, ct, pt, photoNew, devLink = "", typingT, lastIn = 0, lastTyping = 0;
const CURRENCIES = { PK:"PKR", GB:"GBP", CA:"CAD", US:"USD", IN:"INR", AE:"AED", AU:"AUD", NZ:"NZD", DE:"EUR", FR:"EUR", SA:"SAR", BD:"BDT", NG:"NGN", ZA:"ZAR", TR:"TRY", SG:"SGD" };
const currency = () => CURRENCIES[$("#pf")?.elements.country?.value || me?.country || "PK"] || "USD";
const money = n => { try { return new Intl.NumberFormat(undefined, { style:"currency", currency:currency(), maximumFractionDigits:0 }).format(Number(n)||0); } catch { return `${currency()} ${(Number(n)||0).toLocaleString()}`; } };
window.rmMoney = money;

let googleConfig=null,turnstileToken="",turnstileWidget=null,pendingGoogleCredential="";
function loadAuthScript(src,ready){if(ready())return Promise.resolve();return new Promise((resolve,reject)=>{let script=document.querySelector('script[data-auth-src="'+src+'"]');if(!script){script=document.createElement("script");script.src=src;script.async=true;script.defer=true;script.dataset.authSrc=src;document.head.appendChild(script);}script.addEventListener("load",()=>ready()?resolve():reject(new Error("Authentication service did not initialize.")),{once:true});script.addEventListener("error",()=>reject(new Error("Could not load an authentication service. Check your connection.")),{once:true});});}
function mountTurnstile(target="#turnstile-box"){const box=$(target);if(!box||!window.turnstile||!googleConfig?.turnstileSiteKey)return;if(turnstileWidget!==null){try{window.turnstile.remove(turnstileWidget);}catch(e){}turnstileWidget=null;}turnstileToken="";box.innerHTML="";turnstileWidget=window.turnstile.render(box,{sitekey:googleConfig.turnstileSiteKey,callback:t=>{turnstileToken=t;}, "expired-callback":()=>{turnstileToken="";}, "error-callback":()=>{turnstileToken="";}});}
async function setupGoogleAuth(){try{googleConfig=await api("/auth/config");if(!googleConfig.googleClientId||!googleConfig.turnstileSiteKey)throw new Error("Google OAuth and Turnstile keys must be configured before sign-in can be used.");await Promise.all([loadAuthScript("https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",()=>!!window.turnstile),loadAuthScript("https://accounts.google.com/gsi/client",()=>!!window.google?.accounts?.id)]);mountTurnstile();window.google.accounts.id.initialize({client_id:googleConfig.googleClientId,callback:result=>googleSignIn(result.credential)});window.google.accounts.id.renderButton($("#google-btn"),{type:"standard",theme:"outline",size:"large",shape:"pill",text:"continue_with",width:280});}catch(e){const err=$("#err");if(err)err.textContent=e.message;}}
async function googleSignIn(credential,profile={}){const err=$("#google-profile-wrap")&&!$("#google-profile-wrap").hidden?$("#profile-err"):$("#err");if(!turnstileToken){if(err)err.textContent="Complete the security check before continuing.";return;}const challenge=turnstileToken;turnstileToken="";try{const result=await api("/auth/google","POST",{credential,turnstileToken:challenge,...profile});if(result.profileRequired){pendingGoogleCredential=credential;$("#google-profile-wrap").hidden=false;$("#google-btn").hidden=true;$("#turnstile-box").hidden=true;const pErr=$("#profile-err");if(pErr)pErr.textContent=result.error||"";mountTurnstile("#turnstile-profile");return;}pendingGoogleCredential="";setToken('session');me=result.user;if(me?.isAdmin){location.replace("/admin.html");return;}connect();await badges();to(me.done?"home":"profile");}catch(e){if(err)err.textContent=e.message;else toast(e.message,true);if(window.turnstile&&turnstileWidget!==null){try{window.turnstile.reset(turnstileWidget);}catch(x){}}}}
const validPhoneInput=value=>{const phone=String(value||"").trim();if(!/^\+[1-9]\d{7,14}$/.test(phone))return false;const digits=phone.slice(1);return !/^([0-9])\1+$/.test(digits)&&!/^(?:0123456789|1234567890|9876543210)$/.test(digits.slice(-10));};
const ST = { 3: "3 months", 6: "6 months", 12: "12+ months" }, STEPS = 4;
const STARTERS = [["Night owl", "I'm a night owl who works late."], ["Early bird", "I'm an early riser and love mornings."], ["Tidy", "I keep the place very tidy."], ["Relaxed", "I'm relaxed about mess."], ["Hosts friends", "I love hosting friends and game nights."], ["Needs quiet", "I need a quiet home to study, it's a must."], ["Works from home", "I work from home."], ["No smokers", "Please no smokers."], ["Has a pet", "I have a cat."]];
const SIDEBAR_KEY = "rm_sidebar_collapsed", THEME_KEY = "rm_theme", curTheme = () => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
function paintTheme() { const b = $("#theme"), d = curTheme() === "dark"; if (b) { b.innerHTML = ic(d ? "sun" : "moon"); b.title = d ? "Switch to day mode" : "Switch to night mode"; b.setAttribute("aria-pressed", d); } }
function setTheme(t) { document.documentElement.setAttribute("data-theme", t); try { localStorage.setItem(THEME_KEY, t); } catch (e) {} paintTheme(); }
function sidebarCollapsed() { try { return localStorage.getItem(SIDEBAR_KEY) === "1"; } catch (e) { return false; } }
function paintSidebarToggle() {
  const b = $("#sidebar-toggle"), shell = $(".shell"); if (!b || !shell) return;
  const collapsed = sidebarCollapsed(); shell.classList.toggle("sidebar-collapsed", collapsed);
  b.innerHTML = ic(collapsed ? "panel-left-open" : "panel-left-close");
  b.title = collapsed ? "Expand sidebar" : "Collapse sidebar";
  b.setAttribute("aria-label", b.title); b.setAttribute("aria-pressed", collapsed);
}
function toggleSidebar() { try { localStorage.setItem(SIDEBAR_KEY, sidebarCollapsed() ? "0" : "1"); } catch (e) {} paintSidebarToggle(); }
const sk = n => Array(n).fill('<div class="sk"></div>').join("");
const fill = (f, V) => [...f.elements].forEach(e => { if (!e.name) return; const v = V[e.name] ?? ""; e.type === "radio" ? (e.checked = String(e.value) === String(v)) : e.type === "checkbox" ? (e.checked = !!v) : (e.value = v); });
const toast = (m, bad) => { const t = $("#toast"); t.textContent = m; t.style.background = bad ? "var(--bad)" : ""; t.style.color = bad ? "#fff" : ""; t.classList.add("show"); t.classList.toggle("is-bad", !!bad); replay(t, "rm-toast-pop"); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 3000); };
const to = t => (location.hash === "#" + t ? go() : (location.hash = t));
const time = ts => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const route = () => { const [raw, a] = (location.hash.slice(1) || "home").split("/"); if (raw === "verify" || raw === "reset") return [raw, a]; if(!me&&["discover","u"].includes(raw))return [raw,a]; const p = raw === "ai-lab" && !me?.isAdmin ? "taste" : raw; return [me ? (views[p] && p !== "auth" ? p : "home") : "auth", a]; };

function nav() {
  if (!me) { side.innerHTML = "<div class=\"topbar-inner\"><a class=\"logo\" href=\"/\">RoomieMatch</a><nav class=\"topnav\"><a class=\"nl\" href=\"#discover\">Discover</a><a class=\"nl\" href=\"#\" data-act=\"public-login\">Sign in</a></nav></div>";return; }
  const [p] = route(), L = [["home", "Home", "home"], ["discover", "Discover", "search"], ["requests", "Requests", "bell", B.req], ["chat", "Messages", "chat", B.msg], ["taste", "Test Lab", "flask-conical"], ["profile", "My profile", "user"]];
  side.innerHTML = `<div class="topbar-inner"><a class="logo" href="#home">RoomieMatch</a><nav class="topnav" aria-label="Main navigation">${L.map(([h, l, i, n]) => `<a class="nl ${p === h || (h === "discover" && p === "u") ? "on" : ""}" href="${h === "admin" ? "/admin.html" : "#" + h}" title="${esc(l)}" aria-label="${esc(l)}">${ic(i)}<span>${l}</span>${n ? `<em class="bd">${n}</em>` : ""}</a>`).join("")}</nav><div class="topbar-actions"><a class="top-upload" href="#profile">Edit profile</a><a class="top-user" href="#profile" title="My profile">${avatar(me, "sm")}<span>${esc(me.name.split(" ")[0])}</span></a></div></div>`;
  paintSidebarToggle();
}
async function badges() {
  try { const [r, m, s] = await Promise.all([api("/requests"), api("/messages/unread"), api("/ai/status")]); AIS = s; B.req = r.incoming.filter(q => q.status === "pending").length; B.msg = m.n; nav(); } catch (e) {}
}

const views = {
  async auth() {
    app.innerHTML = `<div class="land"><section class="pitch"><div class="auth-visual" aria-hidden="true"><div class="auth-visual-caption"><span>ROOMMATES, REIMAGINED</span><b>Find your kind of home.</b></div></div><div class="logo">RoomieMatch</div><h1>Find a roommate you will actually get along with.</h1>
    <ul><li>Two-way AI scores: how well they fit you and how well you fit them</li><li>Tags and professions read from your own words</li><li>Commute distance, price checks and safety screening built in</li><li>Live chat with typing indicators, read receipts and smart replies</li></ul></section>
    <section class='formside'><div class='auth'><h2>Welcome to RoomieMatch</h2><p class='mu'>Continue with Google or sign in with your email and password.</p>
     <div id='turnstile-box' class='rm-turnstile'></div><div id='google-btn' class='rm-google-btn'></div>
     <div class='divider'><span>OR</span></div><button type='button' class='g wide' data-act='manual-login-toggle' aria-expanded='false'>Sign in with email</button><button type='button' class='g wide' data-act='manual-signup-toggle' style='margin-top:10px'>Create an account with email</button>
     <form id='manual-login-form' hidden style='margin-top:16px'><label>Email address<input name='email' type='email' autocomplete='username' maxlength='254' required></label><label>Password<input name='password' type='password' autocomplete='current-password' maxlength='128' required></label><div class='err' id='manual-login-error' role='alert'></div><button class='wide' type='submit'>Sign in</button><button type='button' class='text-link' data-act='forgot-toggle' style='margin-top:12px'>Forgot or need to set a password?</button><button type='button' class='text-link' data-act='manual-signup-toggle'>New here? Create an account</button></form>
     <form id='manual-signup-form' hidden style='margin-top:16px'><h3>Create your account</h3><label>Email address<input name='email' type='email' autocomplete='email' maxlength='254' required></label><label>Create password<input name='password' type='password' autocomplete='new-password' minlength='15' maxlength='128' required></label><label>Confirm password<input name='confirmPassword' type='password' autocomplete='new-password' minlength='15' maxlength='128' required></label><small class='mu'>Use at least 15 characters for a strong passphrase. You will add your roommate profile after creating your account.</small><div class='err' id='manual-signup-error' role='alert'></div><button class='wide' type='submit'>Create account</button><button type='button' class='text-link' data-act='manual-login-toggle'>Already have an account? Sign in</button></form>
     <section id='reset-panel' hidden style='margin-top:18px'><h3>Reset your password</h3><p class='mu'>We'll email you a one-time code to verify that you own the account.</p><form id='reset-request-form'><label>Account email<input name='email' type='email' autocomplete='email' maxlength='254' required></label><div id='reset-turnstile' class='rm-turnstile'></div><div class='err' id='reset-error' role='alert'></div><button class='wide'>Send verification code</button></form><form id='reset-verify-form' hidden><input name='email' type='hidden'><label>8-digit email code<input name='code' type='text' inputmode='numeric' autocomplete='one-time-code' pattern='[0-9]{8}' minlength='8' maxlength='8' required></label><div class='err' role='alert'></div><button class='wide'>Verify code</button><button type='button' class='text-link' data-act='reset-resend'>Send a new code</button></form><form id='reset-password-form' hidden><input name='resetToken' type='hidden'><label>New passphrase<input name='password' type='password' minlength='15' maxlength='128' autocomplete='new-password' required></label><label>Confirm new passphrase<input name='confirmPassword' type='password' minlength='15' maxlength='128' autocomplete='new-password' required></label><small class='mu'>Use at least 15 characters. A longer passphrase is easier to remember and harder to guess.</small><div class='err' role='alert'></div><button class='wide'>Save new password</button></form><button type='button' class='text-link' data-act='reset-cancel'>Back to sign in</button></section><div id="google-profile-wrap" hidden><div class="divider"><span>One last step</span></div><h3>Complete your account</h3><p class="mu">A valid phone number is required. It stays private and will not appear on your public profile. Ownership will be verified later when WhatsApp verification is introduced.</p>
      <form id="google-profile"><label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+923001234567" pattern="\\+[1-9][0-9]{7,14}" maxlength="16" required></label><small class="mu">Include + and your country code. Example: +923001234567</small>
      <label>Gender<select name="gender" required><option value="">Choose gender</option><option value="male">Male</option><option value="female">Female</option></select></label>
      <div id="turnstile-profile" class="rm-turnstile"></div><div class="err" id="profile-err" role="alert"></div><button class="wide">Continue to RoomieMatch</button></form>
    </div><div class="err" id="err" role="alert"></div><p class="mu">By continuing, you agree to use RoomieMatch responsibly.</p></div></section></div>`;
    setupGoogleAuth();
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
    app.innerHTML = `<section class="home-after"><div class="home-intro"><span class="eyebrow">YOUR ROOMMATE JOURNEY</span><h2>Good living starts<br><em>with the right fit.</em></h2><p>Welcome back, ${esc(me.name.split(" ")[0])}. Here is what is happening in your search.</p></div><div class="mast-stats" id="st"></div><div id="cp"></div><div class="section-heading"><div><span class="eyebrow">CURATED FOR YOU</span><h2>Top matches</h2><p class="mu">People whose routines, priorities and home preferences line up with yours.</p></div><a class="text-link" href="#discover">Explore all matches ${ic("search")}</a></div><div class="grid" id="g">${sk(3)}</div></section>`;
    const [L] = await Promise.all([api("/people?sort=match"), badges()]), top = L.filter(o => !o.match.block);
    if (!$("#st")) return;
    $("#st").innerHTML = [["Strong matches", top.filter(o => o.match.s >= 75).length, "discover"], ["Requests waiting", B.req, "requests"], ["Unread messages", B.msg, "chat"]].map(([l, n, h]) => `<a class="stat" href="#${h}"><b data-count-to="${n}">0</b><small class="mu">${l}</small></a>`).join("");
    const pc = complete(me); $("#cp").innerHTML = pc < 100 ? `<div class="note"><b>Your profile is ${pc}% complete.</b> A full profile gets better matches. <a href="#profile">Finish it now</a><div class="mt"><i style="width:${pc}%"></i></div></div>` : "";
    if ((me.taste_n || 0) < 6) $("#cp").insertAdjacentHTML("beforeend", '<div class="note"><b>Teach the AI your taste.</b> Two minutes in <a href="#taste">Taste Lab</a> and Discover starts ordering people the way you would.</div>');
    $("#g").innerHTML = top.slice(0, 3).map(card).join("") || '<div class="empty"><b>No matches yet</b></div>';
  },

  discover() {
    app.innerHTML = `<section class="page-cover discover-cover"><div class="cover-orb"></div><span class="eyebrow">THE ROOMIEMATCH COMMUNITY</span><h1>Meet your next<br>great housemate.</h1><p>Thoughtful matches based on lifestyle, budget and the way you like to live.</p><div class="cover-actions"><span class="cover-note">${ic("sparkles")} ${me ? "AI-ranked people, not random listings" : "Browse public roommate profiles"}</span></div></section><div class="section-heading discover-heading"><div><span class="eyebrow">EXPLORE PEOPLE</span><h2>Discover roommates</h2><p class="mu">${me ? "Suggestions and requests are limited to your selected gender group." : "Explore roommate profiles freely. Sign in only when you want to contact someone."}</p></div>${me ? '<a class="text-link" href="#taste">Tune your taste '+ic("sparkles")+'</a>' : '<a class="text-link" href="#">Sign in to connect</a>'}</div><form class="tools" id="fl">
    <div class="row"><input name="city" placeholder="City" aria-label="City"><input name="max" type="number" placeholder="Max budget" aria-label="Max budget"><select name="sort" aria-label="Sort"><option value="match">Best match</option><option value="budget">Lowest budget</option><option value="new">Newest</option></select></div>
    <div class="row"><span class="lb">Property</span>${seg("type", [["", "Any"], ...Object.entries(TYPE)])}<span class="lb">Bedrooms</span>${seg("beds", [["", "Any"], [1, "1"], [2, "2"], [3, "3+"]])}</div>
    <div class="row"><span class="lb">Who</span>${seg("role", [["", "Everyone"], ["host", "Offering"], ["seeker", "Seeking"]])}${tog("furn", "Furnished")}${me ? tog("saved", "Saved only") : ""}</div></form><div class="grid" id="g">${sk(6)}</div>`;
    fill($("#fl"), F); return load();
  },

  async u(id) {
    app.innerHTML = sk(1);
    const o = await api((me?"/people/":"/public/people/") + id), m = o.match||{s:0,rank:0,block:""};
    const act = { "": m.block ? '<button disabled>Not compatible</button>' : `<button data-act="conn" data-id="${o.id}">Send request</button>`, "pending-out": '<button disabled>Request sent</button>', "pending-in": '<a class="btn" href="#requests">Review their request</a>', accepted: `<a class="btn" href="#chat/${o.id}">Message</a>`, declined: '<button disabled>Declined</button>', expired: `<button data-act="conn" data-id="${o.id}">Send again</button>` }[o.rel];
    const facts = [["Property", TYPE[o.type]], ["Bedrooms", o.beds], ["Furnished", o.furn ? "Yes" : "No"], ["Budget", `${money(o.min)}-${money(o.max)}/mo`], ["Move-in", o.movein || "Flexible"], ["Stay", ST[o.stay] || "6 months"]];if(!me){app.innerHTML=`<a href='#discover' class='mu'>&larr; Back to discover</a><div class='hero'><div class='cb' style='--h:${hue(o.name)}'></div><div class='hd'>${avatar(o,'lg')}<div class='gr'><h2>${esc(o.name)}, ${o.age}</h2><span class='mu'>${esc(o.profession||'')} · ${esc(o.city||'No city yet')} · ${o.role==='host'?'Offering':'Looking for'} a ${TYPE[o.type].toLowerCase()}</span></div></div></div><div class='cols'><section class='pan'><h3>About</h3><p>${esc(o.bio||'No description yet.')}</p><div>${chips(o.tags)}</div><h3>Lifestyle</h3><div>${chipsHtml(chipsOf(o))}</div></section><section class='pan'><h3>Place and budget</h3><dl class='facts2'>${facts.map(([a,b])=>`<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl><p class='mu'>Sign in to view personalized compatibility and contact this person.</p><a class='btn' href='#'>Sign in to send a request</a></section></div>`;return;}

    app.innerHTML = `<a href="#discover" class="mu">&larr; Back to discover</a><div class="hero"><div class="cb" style="--h:${hue(o.name)}"></div><div class="hd">${avatar(o, "lg")}
    <div class="gr"><h2>${esc(o.name)}, ${o.age}</h2><span class="mu">${o.profession ? esc(o.profession) + " · " : ""}${esc(o.city || "No city yet")} · ${o.role === "host" ? "Offering" : "Looking for"} a ${TYPE[o.type].toLowerCase()}${o.verified ? ' · <span class="ver">Verified</span>' : ""}</span></div>${ring(m)}</div>
    <div class="acts">${act}<button class="g ${o.saved ? "on" : ""}" data-act="save" data-id="${o.id}">${ic("heart")} ${o.saved ? "Saved" : "Save"}</button><button class="g" data-act="block" data-id="${o.id}">Block</button><button class="g" data-act="report" data-id="${o.id}">Report</button></div></div>
    <div class="cols"><section class="pan"><h3 style="margin-top:0">About</h3><p>${esc(o.bio || "No description yet.")}</p><div>${chips(o.tags)}</div>${o.persona ? `<p class="mu" style="margin:8px 0 0">Roommate persona: <b>${esc(o.persona)}</b></p>` : ""}<h3>Lifestyle</h3><div>${chipsHtml(chipsOf(o)) || '<span class="mu">Not specified</span>'}</div></section>
    <section class="pan"><h3 style="margin-top:0">Place and budget</h3><dl class="facts2">${facts.map(([a, b]) => `<div><dt>${a}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>${priceHtml(o)}${distHtml(m)}
    <h3>Compatibility</h3><p class="mu">Curious how your lifestyles line up? Open the comparison whenever you like.</p><button class="g" data-act="cmp" aria-expanded="false">Compare lifestyle with you</button></section></div>
    <section class="pan" id="cmp" hidden style="margin-top:16px">${cmpPanel(o, m, me)}</section><section class="pan" id="sim" hidden style="margin-top:16px"></section>`;
    api(`/people/${id}/similar`).then(L => { const box = $("#sim"); if (!box || !L.length) return; box.innerHTML = `<h3 style="margin-top:0">People like ${esc(o.name)}</h3><p class="mu">Similar lifestyle, wording and persona${L.some(x => x.why.includes("liked by similar people")) ? ", and liked by the same people" : ""}.</p><div class="grid">${L.map(card).join("")}</div>`; box.hidden = false; staggerElements(box); }).catch(() => {});
  },

  profile() {
    step = 0; touched = new Set(); photoNew = undefined; const sec = (t, h) => `<section data-s hidden><h3>${t}</h3>${h}</section>`;
    app.innerHTML = `<div class="profile-page-head"><div><span class="eyebrow">YOUR SPACE</span><h2>My profile</h2><p class="mu">Your roommate profile at a glance.</p></div><button type="button" class="primary" data-act="edit-profile">Edit profile ${ic("edit-3")}</button></div>
    <section class="profile-overview">
      <div class="profile-overview-main">${avatar(me, "profile-large-avatar")}<div class="profile-overview-identity"><h2>${esc(me.name || "Your name")}</h2><p class="mu">${esc([me.age ? `${me.age} years old` : "", me.city, me.country].filter(Boolean).join(" · ") || "Add your location")}</p><div class="profile-tags">${[me.role === "host" ? "Offering a place" : "Looking for a place", me.profession, me.gender].filter(Boolean).map(x => `<span>${esc(x)}</span>`).join("")}</div></div></div>
      <div class="profile-overview-grid">
        <div><small>Monthly budget</small><b>${me.min || me.max ? `${money(me.min || 0)} – ${money(me.max || 0)}` : "Not added"}</b></div>
        <div><small>Preferred area</small><b>${esc(me.area || me.city || "Not added")}</b></div>
        <div><small>Property type</small><b>${esc(TYPE[me.type] || me.type || "Not specified")}</b></div>
        <div><small>Stay length</small><b>${esc(me.stay ? `${me.stay}+ months` : "Flexible")}</b></div>
      </div>
      <div class="profile-bio"><small>ABOUT ME</small><p>${esc(me.bio || "Add a short introduction so potential roommates can get to know you.")}</p></div>
      <div class="profile-overview-footer"><span>${complete(me)}% profile completeness</span><span class="profile-complete-track"><i style="width:${complete(me)}%"></i></span></div>
    </section>
    <div id="profile-editor" hidden><p class="mu" id="stp"></p><div class="prog"><i id="pg"></i></div><form id="pf" class="wiz">
    ${sec("About you", `<div class="photo"><div id="pp"></div><div><button type="button" class="g sm" data-act="photo">Upload photo</button> <button type="button" class="g sm" data-act="photo-rm">Remove</button><p class="mu"><small>Optional. JPG, PNG or WebP. We crop it to a square.</small></p><input type="file" id="pf-file" accept="image/jpeg,image/png,image/webp" hidden></div></div><div class="two"><label>Name<input name="name" required></label><label>Age<input name="age" type="number" min="18" max="99"></label></div><label>Mobile number<input name="phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="+923001234567" pattern="\+[1-9][0-9]{7,14}" maxlength="16" required></label><small class="mu">Use international format with + and country code. It stays private and is not verified yet.</small><div class="two"><label>Gender<select name="gender" required><option value="">Choose gender</option><option value="male">Male</option><option value="female">Female</option></select></label></div><div class="two"><label>City<input name="city" required></label><label>Country<select name="country"><option value="PK">Pakistan · PKR</option><option value="GB">United Kingdom · GBP</option><option value="CA">Canada · CAD</option><option value="US">United States · USD</option><option value="IN">India · INR</option><option value="AE">United Arab Emirates · AED</option><option value="AU">Australia · AUD</option><option value="NZ">New Zealand · NZD</option><option value="DE">Germany · EUR</option><option value="FR">France · EUR</option><option value="SA">Saudi Arabia · SAR</option><option value="BD">Bangladesh · BDT</option><option value="NG">Nigeria · NGN</option><option value="ZA">South Africa · ZAR</option><option value="TR">Türkiye · TRY</option><option value="SG">Singapore · SGD</option></select></label></div><p class="mu"><small>Roommate suggestions are only shown within the same gender group.</small></p><label>I am</label>${seg("role", [["seeker", "Looking for a place"], ["host", "Offering a place"]])}`)}
    ${sec("The place", `<label>Property type</label>${seg("type", Object.entries(TYPE))}<label>Bedrooms</label>${seg("beds", [[1, "1"], [2, "2"], [3, "3"], [4, "4+"]])}<div class="seg">${tog("furn", "Furnished")}</div><div class="two"><label>Area<select name="area" id="sel-area"></select></label><label>Study or work location<select name="anchor" id="sel-anchor"></select></label></div><p class="mu"><small>Used to rank people by commute distance.</small></p><div class="two"><label>Min budget (<span data-currency-label></span>/mo)<input name="min" type="number" min="0"></label><label>Max budget (<span data-currency-label></span>/mo)<input name="max" type="number" min="0"></label></div><div class="pricebox" id="pricebox" hidden></div><div class="two"><label>Move-in date<input name="movein" type="date"></label><div><label>Stay length</label>${seg("stay", [["3", "3 mo"], ["6", "6 mo"], ["12", "12+ mo"]])}</div></div>`)}
    ${sec("In your words", `<p class="mu">Describe yourself and the home you want. The AI reads it and fills in your lifestyle, habits and must-haves for you.</p>
      <textarea name="bio" rows="6" maxlength="500" placeholder="Example: I'm a student who studies late and loves quiet evenings. I keep the kitchen spotless, it's a must. No smokers please."></textarea>
      <div class="seg starters">${STARTERS.map(([l, t]) => `<button type="button" class="g sm" data-act="starter" data-t="${esc(t)}">+ ${l}</button>`).join("")}</div>
      <div class="aipanel"><div class="aih"><b>What the AI understood</b><small class="mu" id="aistat"></small></div><div id="aichips"></div><div id="ai-occupations" class="rm-occ-list"><span class="mu">Your work or study details will appear here.</span></div></div>
      <details class="adj"><summary>Not quite right? Adjust manually</summary><div class="q"><b>Profession</b><input name="profession" maxlength="40" placeholder="e.g. Software developer"></div>${TR.map(t => `<div class="q"><b>${t.q}</b>${seg(t.k, t.o)}<small class="mu">How much does this matter to you?</small>${seg("w_" + t.k, IMP)}</div>`).join("")}
      <div class="q"><b>Habits</b><div class="seg">${tog("smoke", "I smoke")}${tog("pets", "I have pets")}${tog("wfh", "I work from home")}${tog("veg", "Vegetarian")}</div></div>
      <div class="q"><b>Dealbreakers</b><div class="seg">${tog("nosmoke", "No smokers")}${tog("nopets", "No pets")}</div></div></details>`)}
    ${sec("Review", `<div id="rv"></div><div class="note"><b>AI tags (up to 2):</b> <span id="pt"></span></div><div class="err" id="err" role="status"></div>`)}
    <div class="nav2"><button type="button" class="g" data-act="back">Back</button><div class="navr"><button type="button" data-act="next">Next</button><button id="sv" hidden>Save profile</button></div></div></form></div>
    <p class="profile-logout"><a href="#" data-act="out">Log out</a></p>`;
    fill($("#pf"), { ...me, beds: Math.min(me.beds, 4), ...Object.fromEntries(TR.flatMap(t => [[t.k, snap(me[t.k])], ["w_" + t.k, snap(me.w[t.k])]])) }); show(); paintChips(); paintPhoto(); $("#sel-area").dataset.v = me.area || ""; $("#sel-anchor").dataset.v = me.anchor || ""; if ((me.bio || "").trim().length >= 8) extractNow(false); if (!validPhoneInput(me.phone)) { $("#profile-editor").hidden = false; $(".profile-page-head")?.classList.add("editing"); toast("Add a valid mobile number to continue using RoomieMatch."); }
  },

  async "ai-lab"() {
    let report = {}; try { report = await fetch("/data/ai-evaluation.json").then(r => r.json()); } catch (e) {}
    let status = AIS || {}; try { status = await api("/ai/status"); AIS = status; nav(); } catch (e) {}
    const auc = report.models?.["Gradient boosting (tuned)"] ?? .9453, base = report.models?.["Rule formula (original)"] ?? .889;
    const setup = report.setup || {users:1500,pairs:60000,test_pairs:2443};
    const blind = report.text?.rows?.find(row => String(row[0]).includes("BLIND test, first look")) || ["Blind first-look",.946,.829,.571,.861];
    const publicData = status.public_data || {}, sources = Array.isArray(publicData.sources) ? publicData.sources : [];
    const sourceRows = sources.map(x => `<div class="rq"><div><b>${esc(x.name || "Public dataset")}</b><br><small class="mu">${esc(x.license || "Licence not reported")}</small></div><b>${Number(x.records || 0).toLocaleString()}</b></div>`).join("");
    app.innerHTML = `<div class="lab-head"><div><h2>AI Lab</h2><p class="mu">Model health and measured benchmark results. Test Lab remains separate for personal taste learning.</p></div><a class="btn g" href="#taste">Open Test Lab</a></div>
      <section class="pan ai-health"><div class="vb"><div><b>Live engine status</b><p class="mu" id="ai-health-label">${esc(status.label || "Checking model status…")}</p></div><span class="ver">${esc(status.engine || "unknown")}</span></div><div class="tiles"><div class="tile"><b>${status.engine === "python" ? "Online" : "Fallback"}</b><small>Inference engine</small></div><div class="tile"><b>${Number(status.n_real || 0).toLocaleString()}</b><small>Real interaction labels</small></div><div class="tile"><b>${status.trained_at ? new Date(status.trained_at).toLocaleDateString() : "—"}</b><small>Last model training</small></div></div><p class="mu"><small>${status.engine === "python" ? "Python ML service is responding." : "Python ML service is not currently responding; the app is using its local rules fallback. Start the AI service to enable learned matching and Taste Lab."}</small></p></section>
      <section class="pan"><div class="vb"><div><h3>Public training data</h3><p class="mu"><small>Only verified CC0/public-domain sources are ingested.</small></p></div><span class="ver">${sources.length ? "Sources recorded" : "Not yet fetched"}</span></div>${sourceRows || '<p class="mu">No approved external datasets are recorded in this model build. Run <code>npm run ai:train:public</code> on a machine with internet access to fetch the CC0 occupation dictionary and Civil Comments sample.</p>'}<div class="tiles"><div class="tile"><b>${Number(publicData.occupation_titles || 0).toLocaleString()}</b><small>Occupation title records</small></div><div class="tile"><b>${Number(publicData.moderation_examples || 0).toLocaleString()}</b><small>Moderation text examples</small></div></div></section>
      <h3>Measured model performance</h3><p class="mu"><small>Offline evaluation on a user-disjoint synthetic test set — not a claim of accuracy on real roommate outcomes.</small></p>
      <div class="tiles ai-metrics"><div class="tile t-hi"><b>${(auc*100).toFixed(2)}%</b><small>Compatibility AUC</small></div><div class="tile"><b>${(base*100).toFixed(2)}%</b><small>Original rules AUC</small></div><div class="tile"><b>${(Number(report.calibration?.ece ?? .0187)*100).toFixed(2)}%</b><small>Calibration error (ECE)</small></div><div class="tile"><b>${Number(setup.test_pairs || 2443).toLocaleString()}</b><small>Held-out test pairs</small></div><div class="tile"><b>${(Number(report.ranking?.ndcg5?.mutual ?? .9902)*100).toFixed(2)}%</b><small>Two-way ranking NDCG@5</small></div><div class="tile"><b>${(Number(report.occupation_unseen_titles ?? .9948)*100).toFixed(2)}%</b><small>Unseen job-title accuracy</small></div></div>
      <section class="pan"><h3>Free-text extraction benchmark</h3><div class="tiles"><div class="tile"><b>${(Number(blind[4])*100).toFixed(1)}%</b><small>First-look blind overall</small></div><div class="tile"><b>${(Number(blind[1])*100).toFixed(1)}%</b><small>Occupation detection</small></div><div class="tile"><b>${(Number(blind[2])*100).toFixed(1)}%</b><small>Lifestyle detection</small></div><div class="tile"><b>${(Number(blind[3])*100).toFixed(1)}%</b><small>Habit detection</small></div></div><p class="mu"><small>Blind set: 37 descriptions, scored once before fixes. The later 98.7% result is excluded because that set was used to fix errors and is no longer independent.</small></p></section>
`;
  },

  async taste() {
    app.innerHTML = `<div class="lab-head"><div><h2>Test Lab</h2><p class="mu">Teach the AI what you like in a roommate. Say whether you could live with each made-up person. It learns your personal taste, picks the next profile it is least sure about, and reorders Discover for you.</p></div>${me.isAdmin ? '<a class="btn g" href="#ai-lab">Open AI Lab</a>' : ""}</div>
    <div class="cols"><section class="pan" id="tl-card">${sk(1)}</section><section class="pan" id="tl-learn"><p class="mu">Loading...</p></section></div>
    <section class="pan rm-interest-panel" id="rm-interest-panel"><h3 style="margin-top:0">Your roommate interests</h3><p class="mu">Add interests that describe your lifestyle and the kind of home you enjoy. These stay private to your account.</p><form id="rm-interest-form" class="row"><input name="interest" maxlength="32" placeholder="e.g. Gaming, cooking, hiking" aria-label="Add an interest"><button>Add interest</button></form><div id="rm-interest-tags" class="rm-interest-tags"></div><small class="mu" id="rm-interest-help">Up to 12 interests, 32 characters each.</small></section>`;
    try { paintLearn(await api("/taste/state")); } catch (e) { $("#tl-learn").innerHTML = `<p class="bad">${esc(e.message)}</p>`; $("#tl-card").innerHTML = ""; return; }
    await tasteLoad(); await loadInterests();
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
    app.innerHTML = `<section class="messages-page"><div class="messages-heading"><div><span class="eyebrow">STAY IN TOUCH</span><h1>Messages</h1><p class="mu">Your roommate conversations, all in one place.</p></div><span class="messages-secure">${ic("chat")} Private conversations</span></div><div class="chat ${id ? "open" : ""}"><aside id="cl"><div class="chat-list-head"><div><b>Inbox</b><small class="mu">Your connections</small></div><span class="inbox-count" id="inbox-count">0</span></div><label class="chat-search-wrap">${ic("search")}<input id="chat-search" type="search" placeholder="Search conversations" autocomplete="off" aria-label="Search conversations"></label><div class="chat-list" id="chat-list"></div></aside><section id="th"><div class="chat-welcome"><div class="welcome-icon">${ic("chat")}</div><h2>Select a conversation</h2><p class="mu">Choose someone from your inbox to start chatting.</p><small>Accepted roommate requests appear here.</small></div></section></div></section>`;
    lastTh = ""; lastIn = 0; await convoList(id); if (id) await thread(+id);
    poll = setInterval(async () => { if (wsLive()) return; try { await convoList(id); if (id) await thread(+id, true); } catch (e) {} }, 4000); // polling only while the live connection is down
  },
};

let tasteEx = null, userInterests = [];
async function loadInterests(){const box=$("#rm-interest-tags");if(!box)return;try{const r=await api("/taste/interests");userInterests=r.interests||[];paintInterests();}catch(e){$("#rm-interest-help").textContent=e.message;}}
function paintInterests(){const box=$("#rm-interest-tags");if(!box)return;box.innerHTML=userInterests.map((x,i)=>'<span class="rm-interest-tag">'+esc(x)+' <button type="button" data-act="interest-remove" data-id="'+i+'" aria-label="Remove interest">×</button></span>').join("")||'<span class="mu">No interests added yet.</span>';}
async function saveInterests(next){const r=await api("/taste/interests","PUT",{interests:next});userInterests=r.interests||[];paintInterests();}
async function tasteLoad() {
  const box = $("#tl-card"); if (!box) return;
  try {
    const r = await api("/taste/next", "POST", {}), e = tasteEx = r.example;
    box.innerHTML = `<div class="top">${avatar(e)}<div><b>${esc(e.name)}, ${e.age}</b><br><small class="mu">${esc(e.city || "")} · ${e.role === "host" ? "Offering" : "Looking for"} a ${TYPE[e.type].toLowerCase()} · ${e.beds} bed · ${money(e.min)}-${money(e.max)}</small></div></div>
    <p style="margin:12px 0 4px">${chips(e.tags || [])}</p><div>${chipsHtml(chipsOf(e))}</div><p class="mu">${esc(e.bio || "")}</p>
    <div class="tl-actions"><button class="g" data-act="tl" data-a="0">Not for me</button><button data-act="tl" data-a="1">I could live with them</button></div>
    <small class="mu">A made-up profile for training. The AI chose it because it is ${r.mode === "random" ? "random" : "the one it is least sure how you would feel about"}.</small>`;
    replay(box, "rm-view-enter");
  } catch (err) { box.innerHTML = `<p class="bad">${esc(err.message)}</p>`; }
}
function paintLearn(s) {
  const box = $("#tl-learn"); if (!box) return;
  box.innerHTML = `<h3 style="margin-top:0">What the AI has learned</h3><div class="mt"><i style="width:${Math.min(100, (s.n / 20) * 100)}%"></i></div>
  <p class="mu"><small>${s.n} answers. ${s.n >= 6 ? "Your taste now reorders Discover." : "Answer " + (6 - s.n) + " more to switch on personal ranking."}</small></p>
  ${s.n ? `<p class="mu"><small>Before seeing each answer, the AI guessed right ${Math.round(s.accuracy * 100)}% of the time.</small></p>` : ""}
  ${s.explain && s.explain.length ? `<ul class="learn">${s.explain.map(x => `<li><b>${esc(x.label)}</b> <span class="mu">${x.effect}</span></li>`).join("")}</ul>` : '<p class="mu">Answer a few profiles to begin.</p>'}
  ${s.n ? '<button class="g sm" data-act="tl-reset">Start over</button>' : ""}`;
}
async function load() {
  const q = new URLSearchParams(Object.entries(F).filter(([, v]) => v)), g = $("#g");
  try { const L = await api((me?"/people?":"/public/people?") + q); if ($("#g")) { $("#g").innerHTML = L.map(card).join("") || '<div class="empty"><b>No one fits those filters</b><p class="mu">Clear a filter or raise your budget.</p></div>'; staggerElements($("#g")); } }
  catch (e) { if (g) g.innerHTML = `<p class="bad">${esc(e.message)}</p>`; }
}
async function convoList(id) {
  convos = await api("/messages");
  const list = $("#chat-list"); if (!list) return;
  const count = $("#inbox-count"); if (count) count.textContent = convos.length;
  list.innerHTML = convos.map(x => `<a class="ci ${+id === x.user.id ? "on" : ""}" href="#chat/${x.user.id}" data-chat-name="${esc(x.user.name.toLowerCase())}">${avatar(x.user, "chat-avatar")}<span class="ci-copy"><span class="ci-top"><b>${esc(x.user.name)}</b>${x.unread ? `<em class="bd">${x.unread}</em>` : ""}</span><small class="ci-preview">${x.last ? esc(x.last.text.slice(0, 54)) : "Start a conversation"}</small><small class="ci-meta">${x.last ? time(x.last.at) : "Connected"}</small></span></a>`).join("") || '<div class="chat-list-empty"><span>✦</span><b>No conversations yet</b><small>When a roommate request is accepted, your chat will appear here.</small></div>';
  const search = $("#chat-search"); if (search && !search.dataset.bound) { search.dataset.bound = "1"; search.addEventListener("input", () => { const q = search.value.trim().toLowerCase(); list.querySelectorAll(".ci").forEach(el => { el.hidden = !el.dataset.chatName.includes(q); }); }); }
}
async function thread(id, quiet) {
  const c = convos.find(x => x.user.id === id), t = $("#th"); if (!c || !t) return;
  const L = await api("/messages/" + id), sig = L.map(m => `${m.id}:${m.read ? 1 : 0}:${m.editedAt || 0}:${m.deleted ? 1 : 0}:${m.text}`).join("|");
  if (!quiet || !$("#ms")) { t.innerHTML = `<header class="th"><a href="#chat" class="chat-back" aria-label="Back to inbox">←</a><div class="thread-person">${avatar(c.user, "thread-avatar")}<span><b>${esc(c.user.name)}</b><small class="mu">Roommate connection</small></span></div><a class="thread-profile" href="#u/${id}">View profile ${ic("user")}</a></header><div class="ms" id="ms"></div><div class="typing" id="ty" hidden>${esc(c.user.name)} is typing...</div><div class="sugg" id="sg"></div><form id="mf" data-to="${id}"><input name="text" placeholder="Write a message" maxlength="1000" autocomplete="off" required><button>Send</button></form>`; lastTh = ""; }
  if (sig !== lastTh) {
    const first = lastTh === ""; lastTh = sig; const ms = $("#ms"), mine = [...L].reverse().find(m => m.from === me.id), end = L[L.length - 1], stick = first || (end && end.from === me.id) || ms.scrollHeight - ms.scrollTop - ms.clientHeight < 90; // keep your place when reading older messages
    ms.innerHTML = L.map(m => { const own = m.from === me.id, actions = own && !m.deleted ? `<div class="msg-actions"><button type="button" class="msg-action" data-act="edit-msg" data-id="${m.id}" aria-label="Edit message" title="Edit">${ic("edit")}</button><button type="button" class="msg-action danger" data-act="delete-msg" data-id="${m.id}" aria-label="Delete message" title="Delete">${ic("trash")}</button></div>` : ""; return `<article class="bub ${own ? "me" : ""} ${m.deleted ? "deleted" : ""}" data-message-id="${m.id}"><div class="msg-body">${esc(m.text)}</div>${actions}<small>${time(m.at)}${m.edited ? " · edited" : ""}${own && m.read ? " · Seen" : ""}</small></article>`; }).join("") || '<div class="chat-empty"><b>Your conversation starts here</b><p class="mu">Say hello and get to know your future roommate.</p></div>'; if (stick) ms.scrollTop = ms.scrollHeight;
    const last = L[L.length - 1];
    if (last && last.from !== me.id) { if (last.id !== lastIn) { lastIn = last.id; suggestFor(last.text); } } else if ($("#sg")) $("#sg").innerHTML = "";
  }
}
async function suggestFor(text) { // smart replies: the ML intent model reads the last incoming message
  try { const r = await api("/messages/suggest", "POST", { text }), sg = $("#sg"); if (sg) sg.innerHTML = r.suggestions.map(x => `<button type="button" class="g sm" data-act="sug" data-t="${esc(x)}">${esc(x)}</button>`).join(""); } catch (e) {}
}

function show() {
  const S = [...document.querySelectorAll("[data-s]")]; S.forEach((s, i) => (s.hidden = i !== step)); if (S[step]) replay(S[step], "rm-step-in");
  $("#pg").style.width = ((step + 1) / STEPS) * 100 + "%"; $("#stp").textContent = `Step ${step + 1} of ${STEPS}: ${S[step].querySelector("h3").textContent}`;
  $("#sv").hidden = step < STEPS - 1; $("[data-act=next]").hidden = step >= STEPS - 1; $("[data-act=back]").style.visibility = step ? "visible" : "hidden";
  if (step === 1) { loadPlaces(); paintCurrencyLabels(); priceNow(); }
  if (step === STEPS - 1) renderReview();
}
function paintCurrencyLabels() { document.querySelectorAll("[data-currency-label]").forEach(x => x.textContent = CURRENCIES[$("#pf")?.elements.country?.value || me?.country || "PK"] || "USD"); }
function read(f) {
  const d = new FormData(f), n = k => +d.get(k), m = { w: {} };
  ["name", "gender", "phone", "city", "country", "bio", "role", "type", "movein", "stay", "profession", "area", "anchor"].forEach(k => (m[k] = d.get(k) || ""));
  m.age = n("age") || 22; ["min", "max", "beds"].forEach(k => (m[k] = n(k)));
  ["smoke", "pets", "wfh", "veg", "nosmoke", "nopets", "furn"].forEach(k => (m[k] = d.get(k) ? 1 : 0));
  TR.forEach(t => { m[t.k] = n(t.k) || 3; m.w[t.k] = n("w_" + t.k) || 3; }); return m;
}
const setRadio = (f, n, v) => f.querySelectorAll(`input[name="${n}"]`).forEach(e => (e.checked = String(e.value) === String(v)));
function paintPhoto() { const f = $("#pf"), box = $("#pp"); if (!f || !box) return; box.innerHTML = avatar({ name: f.elements.name.value || me.name, photo: photoNew === undefined ? me.photo : photoNew || "" }, "lg"); }
function applyExtract(f, r) {
  if (!touched.has("profession") && f.elements.profession && r.profession) f.elements.profession.value = r.profession;
  TR.forEach(t => { if (!touched.has(t.k)) setRadio(f, t.k, r.traits[t.k]); if (!touched.has("w_" + t.k)) setRadio(f, "w_" + t.k, r.importance[t.k]); });
  ["smoke", "pets", "wfh", "veg", "nosmoke", "nopets"].forEach(k => { if (!touched.has(k) && f.elements[k]) f.elements[k].checked = !!r.flags[k]; });
}
function paintOccupations(result = lastExtract) {
  const box = $("#ai-occupations"); if (!box) return;
  const list = result && Array.isArray(result.occupations) ? result.occupations : [];
  if (!list.length) { box.innerHTML = '<span class="mu">No clear work or study role detected yet.</span>'; return; }
  box.innerHTML = list.map((o, i) => {
    const badges = [];
    if (o.seniority) badges.push(`<span class="rm-badge primary">${esc(o.seniority)}</span>`);
    if (o.employment) badges.push(`<span class="rm-badge">${esc(o.employment)}</span>`);
    if (o.field) badges.push(`<span class="rm-badge primary">${esc(o.field)}</span>`);
    if (o.level) badges.push(`<span class="rm-badge">${esc(o.level)}</span>`);
    if (o.org) badges.push(`<span class="rm-badge org">${o.org_kind === "institution" ? "At " : "@ "}${esc(o.org)}</span>`);
    if (o.side) badges.push('<span class="rm-badge side">Additional role</span>');
    if (o.status === "seeking") badges.push('<span class="rm-badge seeking">Seeking role</span>');
    return `<div class="rm-occ-card" style="--stagger-index:${i}"><b>${esc(o.title || o.family)}</b><div class="rm-badges">${badges.join("")}</div></div>`;
  }).join("");
}
function paintChips() {
  const f = $("#pf"), box = $("#aichips"); if (!f || !box) return;
  box.innerHTML = chipsHtml(chipsOf(read(f))) || '<span class="mu">Write a few sentences above and your lifestyle will appear here.</span>';
  paintOccupations();
}
async function extractNow(apply = true) {
  const f = $("#pf"); if (!f) return; const bio = f.elements.bio.value.trim();
  if (bio.length < 8) { lastExtract = null; $("#aistat").textContent = ""; return paintChips(); }
  $("#aistat").textContent = "Reading...";
  try { const r = await api("/people/extract", "POST", { bio }); lastExtract = r; if (apply) applyExtract(f, r); $("#aistat").textContent = r.engine === "ml" ? "Python ML model" : "Rule-based fallback"; } catch (e) { $("#aistat").textContent = ""; }
  paintChips();
}
function renderReview() {
  const m = read($("#pf"));
  $("#rv").innerHTML = `<div class="rvw"><b>${esc(m.name || "Your name")}${m.age ? ", " + m.age : ""}</b><br><span class="mu">${esc(m.city || "No city yet")} · ${m.role === "host" ? "Offering" : "Looking for"} a ${(TYPE[m.type] || "place").toLowerCase()} · ${m.beds} bed · ${m.furn ? "furnished" : "unfurnished"}</span>
  <p class="mu">Budget ${money(m.min)}-${money(m.max)}/mo${m.movein ? " · move-in " + esc(m.movein) : ""} · stay ${ST[m.stay] || "6 months"}</p><p>${m.bio ? esc(m.bio) : '<span class="mu">No description yet. Go back and write a few sentences.</span>'}</p><div>${chipsHtml(chipsOf(m))}</div></div>`;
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
    box.hidden = false; box.innerHTML = `<b>AI price check</b><br><small>Typical ${(TYPE[m.type] || "place").toLowerCase()} in ${esc(m.city)}: <b>${money(p.low)}-${money(p.high)}</b> a month (median ${money(p.mid)}).${VERDICT[p.verdict] ? ` Your ${m.role === "host" ? "asking rent" : "budget"} is ${VERDICT[p.verdict]}.` : ""}${p.known_city === false ? " Rough estimate: little data for this city." : ""}</small>`;
  } catch (e) { box.hidden = true; }
}
const priceHtml = o => { const p = o.price; return p ? `<div class="pricebox"><b>AI price check</b><br><small>Typical ${o.type} in ${esc(o.city || "this area")}: <b>${money(p.low)}-${money(p.high)}</b> a month (median ${money(p.mid)}).${VERDICT[p.verdict] ? ` This ${o.role === "host" ? "asking rent" : "budget"} is ${VERDICT[p.verdict]}.` : ""}${p.known_city === false ? " Rough estimate: little data for this city." : ""}</small></div>` : ""; };
const distHtml = m => (distText(m) ? `<p class="mu" style="margin:8px 0 0">${esc(distText(m))}</p>` : "");
function banner() {
  const b = $("#banner"); if (!b) return;
  b.innerHTML = me && !me.verified ? `<div class="note vb"><span><b>Verify your email</b> to send requests and messages. We sent a link to ${esc(me.email || "your inbox")}.${devLink ? ` <a href="${esc(devLink)}">Dev mode: verify now</a>` : ""}</span><button class="g sm" data-act="resend">Resend email</button></div>` : "";
}

const reducedMotion = () => false;
// Slow in, slow out: numbers ease up to their value instead of snapping.
const easeInOut = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
function countUp(el, target, ms = 900) {
  if (reducedMotion() || target === 0) { el.textContent = String(target); return; }
  const start = performance.now();
  const tick = now => {
    if (!el.isConnected) return;
    const t = Math.min(1, (now - start) / ms);
    el.textContent = String(Math.round(target * easeInOut(t)));
    if (t < 1) requestAnimationFrame(tick); else el.closest(".stat")?.classList.add("is-landed");
  };
  requestAnimationFrame(tick);
}
// Exaggerated feedback: restart a one-shot CSS animation class on an element.
function replay(el, cls) { if (!el || reducedMotion()) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); const done = e => { if (e.target !== el) return; el.classList.remove(cls); el.removeEventListener("animationend", done); }; el.addEventListener("animationend", done); }

function staggerElements(root = app) {
  if (!root) return;
  [".grid > .card", ".pan", ".note", ".tiles > .tile", ".rq", ".ci"].forEach(sel => {
    root.querySelectorAll(sel).forEach((el, i) => el.style.setProperty("--stagger-index", String(Math.min(i, 12))));
  });
}

function runCounters() {
  if (document.body.classList.contains("rm-preloading")) return;
  app.querySelectorAll("[data-count-to]").forEach((el, i) => {
    if (el.dataset.counted === "1") return;
    const target = Number(el.dataset.countTo);
    if (Number.isFinite(target)) {
      el.dataset.counted = "1";
      setTimeout(() => countUp(el, target), reducedMotion() ? 0 : 280 + i * 90);
    }
  });
}

function animateView() {
  staggerElements(app);
  const po = app.querySelector(".profile-overview");
  if (po) {
    if (reducedMotion()) po.classList.add("is-entered");
    else requestAnimationFrame(() => requestAnimationFrame(() => po.classList.add("is-entered")));
  }
  runCounters();
}

function go() {
  clearInterval(poll);
  const [p, a] = route(), seq = ++routeSeq;
  document.body.classList.toggle("in", !!me);
  document.body.classList.toggle("out", !me);
  nav(); banner();
  return Promise.resolve(views[p](a)).then(() => {
    if (seq !== routeSeq) return;
    app.dataset.routeReady = "1";
    if (document.body.classList.contains("rm-ready")) replay(app, "rm-view-enter");
    animateView();
  }).catch(x => {
    if (seq !== routeSeq) return;
    app.innerHTML = `<div class="empty"><b>Something went wrong</b><p class="mu">${esc(x.message)}</p></div>`;
  });
}

addEventListener("hashchange", go);
document.addEventListener("change", e => { if (e.target?.name === "country") { paintCurrencyLabels(); priceNow(); } });
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-act]");
  if (!b) { const c = e.target.closest("[data-go]"); if (c) location.hash = c.dataset.go; return; }
  const a = b.dataset.act, id = b.dataset.id;
  try {
    if (a === "edit-profile") { const editor = $("#profile-editor"); if (editor) { editor.hidden = false; b.closest(".profile-page-head")?.classList.add("editing"); editor.scrollIntoView({ behavior: "smooth", block: "start" }); } return; }
    if (a === "manual-login-toggle") { const form=$("#manual-login-form"),signup=$("#manual-signup-form");if(!form)return;const show=form.hidden;form.hidden=!show;if(signup)signup.hidden=true;const signupButton=$("[data-act='manual-signup-toggle']");if(signupButton)signupButton.hidden=false;b.setAttribute("aria-expanded",String(show));if(b.dataset.act==="manual-login-toggle"&&b.tagName==="BUTTON"&&b.closest("#manual-login-form"))return;b.textContent=show?"Hide email sign-in":"Sign in with email";return; }
    if (a === "manual-signup-toggle") { const form=$("#manual-signup-form"),login=$("#manual-login-form");if(!form)return;form.hidden=false;if(login)login.hidden=true;const reset=$("#reset-panel");if(reset)reset.hidden=true;form.querySelector('input[name="email"]')?.focus();return; }
     if(a==="forgot-toggle"){const panel=$("#reset-panel");panel.hidden=false;$("#manual-login-form").hidden=true;$("#google-btn").hidden=true;$("#turnstile-box").hidden=true;$("#reset-request-form").hidden=false;$("#reset-verify-form").hidden=true;$("#reset-password-form").hidden=true;$("#reset-error").textContent="";mountTurnstile("#reset-turnstile");return;}
     if(a==="reset-resend"){const email=$("#reset-verify-form").elements.email.value;$("#reset-request-form").elements.email.value=email;$("#reset-request-form").querySelector("button").disabled=false;$("#reset-request-form").querySelector("button").textContent="Send verification code";$("#reset-request-form").hidden=false;$("#reset-verify-form").hidden=true;$("#reset-error").textContent="";mountTurnstile("#reset-turnstile");return;}if(a==="reset-cancel"){$("#reset-panel").hidden=true;$("#google-btn").hidden=false;$("#turnstile-box").hidden=false;$("#reset-request-form").reset();$("#reset-verify-form").reset();$("#reset-password-form").reset();mountTurnstile();return;}
     if(a==="public-login"){location.hash="";return;}
    if (a === "mode") { e.preventDefault(); mode = b.dataset.m || (mode === "login" ? "signup" : "login"); return go(); }
    if (a === "out") { e.preventDefault(); setToken(null); disconnect(); me = null; B = { req: 0, msg: 0 }; location.hash = ""; return go(); }
    if (a === "resend") { const r = await api("/auth/resend", "POST"); devLink = r.devLink || devLink; banner(); return toast(r.already ? "Your email is already verified." : "Verification email sent."); }
    if (a === "sug") { const i = $("#mf").elements.text; i.value = b.dataset.t; i.focus(); return; }
    if (a === "theme") { setTheme(curTheme() === "dark" ? "light" : "dark"); return; }
    if (a === "sidebar-toggle") { toggleSidebar(); return; }
    if (a === "edit-msg") { const bubble = b.closest("[data-message-id]"), body = bubble?.querySelector(".msg-body"); if (!bubble || !body) return; const original = body.textContent; bubble.innerHTML = `<form class="msg-edit-form" data-mid="${id}" data-to="${route()[1]}"><textarea name="text" maxlength="1000" required>${esc(original)}</textarea><div><button class="sm">Save</button><button type="button" class="g sm" data-act="cancel-edit">Cancel</button></div></form>`; bubble.querySelector("textarea").focus(); return; }
    if (a === "cancel-edit") { return thread(+route()[1], true); }
    if (a === "delete-msg") { if (!confirm("Delete this message for everyone?")) return; await api(`/messages/${route()[1]}/${id}`, "DELETE"); await convoList(route()[1]); await thread(+route()[1], true); toast("Message deleted"); return; }
    if (a === "tl") { b.disabled = true; const r = await api("/taste/answer", "POST", { example: tasteEx, answer: b.dataset.a === "1" }); me.taste_n = r.n; paintLearn(r); toast(r.agreed ? "The AI had guessed that." : "That surprised the AI. It learned from it."); return tasteLoad(); }
    if (a === "tl-reset") { await api("/taste/reset", "POST"); me.taste_n = 0; toast("Taste Lab reset"); return go(); }
    if (a === "interest-remove") { const next=[...userInterests]; next.splice(Number(id),1); await saveInterests(next); return; }
    if (a === "photo") return $("#pf-file").click();
    if (a === "photo-rm") { photoNew = null; return paintPhoto(); }
    if (a === "starter") { const t = $("#pf").elements.bio; t.value = (t.value.trim() + " " + b.dataset.t).trim().slice(0, 500); return extractNow(); }
    if (a === "cmp") { const p = $("#cmp"), open = p.hidden; p.hidden = !open; b.setAttribute("aria-expanded", open); b.textContent = open ? "Hide comparison" : "Compare lifestyle with you"; if (open) p.scrollIntoView({ behavior: "smooth", block: "nearest" }); return; }
    if (a === "next") { if (step === 0 && !$("#pf").reportValidity()) return; step++; return show(); }
    if (a === "back") { step--; return show(); }
    if (a === "conn") { if(!me){location.hash="";return;} await api("/requests", "POST", { to: id }); toast("Request sent"); return go(); }
    if (a === "acc" || a === "dec") { await api(`/requests/${id}/respond`, "POST", { action: a === "acc" ? "accept" : "decline" }); toast(a === "acc" ? "Connected. You can now message them." : "Request declined"); await badges(); return go(); }
    if (a === "save") { if(!me){location.hash="";return;} const r = await api(`/people/${id}/save`, "POST"); toast(r.saved ? "Saved" : "Removed from saved"); if (route()[0] === "u") return go(); b.classList.toggle("on", r.saved); b.setAttribute("aria-pressed", r.saved); if (r.saved) replay(b, "rm-pop"); }
    if (a === "block") { if(!me){location.hash="";return;} if (!confirm("Block this person? You will no longer see each other.")) return; await api(`/people/${id}/block`, "POST"); toast("Blocked"); to("discover"); }
    if (a === "report") { if(!me){location.hash="";return;} const reason = prompt("What is the problem? (spam, fake profile, harassment...)"); if (!reason) return; await api(`/people/${id}/report`, "POST", { reason }); toast("Report sent to the moderators"); }
  } catch (err) { toast(err.message, true); }
});
document.addEventListener("input", e => {
  const f = e.target.form; if (!f) return;
  if (f.id === "fl") { F = Object.fromEntries([...new FormData(f)].filter(([, v]) => v)); F.sort = F.sort || "match"; clearTimeout(timer); timer = setTimeout(load, 250); }
  if (f.id === "pf") {
    const n = e.target.name; if (e.target.tagName === "SELECT") e.target.dataset.v = e.target.value;
    if (n === "name") paintPhoto();
    if (n === "city") { clearTimeout(ct); ct = setTimeout(() => { loadPlaces(); priceNow(); }, 450); }
    if (["type", "beds", "furn", "min", "max", "area", "role"].includes(n)) { clearTimeout(pt); pt = setTimeout(priceNow, 450); }
    if (n === "bio") { clearTimeout(xt); xt = setTimeout(extractNow, 500); } else if (n) { touched.add(n); if (step === 2) paintChips(); }
  }
  if (f.id === "mf" && Date.now() - lastTyping > 1500) { lastTyping = Date.now(); wsSend({ type: "typing", to: +f.dataset.to }); }
});
document.addEventListener("change", async e => {
  if (e.target.id !== "pf-file") return; const file = e.target.files[0]; if (!file) return;
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10e6) return toast("Choose a JPG, PNG or WebP image under 10 MB.", true);
  const r = await openCropper(file); e.target.value = ""; if (r === undefined) toast("Could not read that image.", true); else if (r) { photoNew = r; paintPhoto(); }
});
document.addEventListener("submit", async e => {
  e.preventDefault(); const f = e.target, err = $("#err");
  try {
    if (f.id === "google-profile") { const d=Object.fromEntries(new FormData(f)); await googleSignIn(pendingGoogleCredential,d); return; }
    if (f.id === "manual-signup-form") {
      const target=$("#manual-signup-error"),password=f.elements.password.value,confirmation=f.elements.confirmPassword.value;
      if(password!==confirmation){if(target)target.textContent="The passwords do not match.";return;}
      const button=f.querySelector('button[type="submit"]');if(!button){if(target)target.textContent="Sign-up form is incomplete. Please refresh and try again.";return;}
      if(!turnstileToken){if(target)target.textContent="Complete the security check before creating your account.";return;}
      button.disabled=true;button.textContent="Creating account…";
      try{const challenge=turnstileToken;turnstileToken="";const result=await api("/auth/password-signup","POST",{email:f.elements.email.value.trim(),password,turnstileToken:challenge});setToken("session");me=result.user;connect();await badges();to("profile");}
      catch(error){if(target)target.textContent=error.message||"Could not create your account. Please try again.";button.disabled=false;button.textContent="Create account";if(window.turnstile&&turnstileWidget!==null){try{window.turnstile.reset(turnstileWidget);}catch(e){}}}
      return;
    }
    if (f.id === "manual-login-form") {
      const button=f.querySelector('button[type="submit"], button:not([type="button"])');if(!button){const message="Sign-in form is incomplete. Please refresh the page and try again.";const target=$("#manual-login-error");if(target)target.textContent=message;else toast(message,true);return;}button.disabled=true;button.textContent="Signing in…";
      const challenge=turnstileToken;turnstileToken="";try{const result=await api("/auth/password-login","POST",{email:f.elements.email.value.trim(),password:f.elements.password.value,turnstileToken:challenge});setToken('session');me=result.user;if(me?.isAdmin){location.replace("/admin.html");return;}connect();await badges();if(!validPhoneInput(me.phone))to("profile");else to(me.done?"home":"profile");}
      catch(error){$("#manual-login-error").textContent=error.message;button.disabled=false;button.textContent="Sign in";if(window.turnstile&&turnstileWidget!==null){try{window.turnstile.reset(turnstileWidget);}catch(e){}}}
      return;
    }
    if(f.id==="reset-request-form"){
       const button=f.querySelector('button[type="submit"], button:not([type="button"])');if(!button){$("#reset-error").textContent="Password reset form is incomplete. Please refresh and try again.";return;}button.disabled=true;button.textContent="Sending code…";
       try{const challenge=turnstileToken;turnstileToken="";const email=f.elements.email.value.trim();await api("/auth/password-reset/request","POST",{email,turnstileToken:challenge});button.disabled=false;button.textContent="Send verification code";$("#reset-verify-form").elements.email.value=email;$("#reset-verify-form").elements.code.value="";$("#reset-verify-form").querySelector("button").disabled=false;$("#reset-verify-form").querySelector("button").textContent="Verify code";f.hidden=true;$("#reset-verify-form").hidden=false;$("#reset-error").textContent="If an account exists for that email, a verification code has been sent. Check your inbox and spam folder.";}
       catch(x){$("#reset-error").textContent=x.message||"Could not send a verification code.";button.disabled=false;button.textContent="Send verification code";if(window.turnstile&&turnstileWidget!==null){try{window.turnstile.reset(turnstileWidget);}catch(e){}}}return;
     }
     if(f.id==="reset-verify-form"){
       const button=f.querySelector('button[type="submit"], button:not([type="button"])');if(!button){const target=f.querySelector(".err");if(target)target.textContent="Verification form is incomplete. Please refresh and try again.";return;}button.disabled=true;button.textContent="Verifying…";
       try{const result=await api("/auth/password-reset/verify","POST",{email:f.elements.email.value,code:f.elements.code.value});button.disabled=false;button.textContent="Verify code";f.hidden=true;$("#reset-password-form").hidden=false;$("#reset-password-form").elements.resetToken.value=result.resetToken;}
       catch(x){f.querySelector(".err").textContent=x.message||"The code could not be verified.";button.disabled=false;button.textContent="Verify code";}return;
     }
     if(f.id==="reset-password-form"){
       const password=f.elements.password.value,confirmation=f.elements.confirmPassword.value;
       if(password!==confirmation){f.querySelector(".err").textContent="The passwords do not match.";return;}
       const button=f.querySelector('button[type="submit"], button:not([type="button"])');if(!button){const target=f.querySelector(".err");if(target)target.textContent="Password form is incomplete. Please refresh and try again.";return;}button.disabled=true;button.textContent="Saving password…";
       try{await api("/auth/password-reset/complete","POST",{resetToken:f.elements.resetToken.value,password});f.reset();setToken(null);me=null;disconnect();$("#reset-panel").hidden=true;$("#google-btn").hidden=false;$("#turnstile-box").hidden=false;$("#manual-login-form").hidden=false;$("#err").textContent="Password changed successfully. Please sign in with your new password.";mountTurnstile();}
       catch(x){f.querySelector(".err").textContent=x.message||"Could not change the password.";button.disabled=false;button.textContent="Save new password";}return;
     }
     if (f.id === "rm-interest-form") { const v=f.elements.interest.value.trim(); if(!v)return; if(userInterests.length>=12)return toast("You can add up to 12 interests.",true); if(userInterests.some(x=>x.toLowerCase()===v.toLowerCase()))return toast("That interest is already on your list.",true); await saveInterests([...userInterests,v]); f.reset(); return toast("Interest saved."); }
    if (f.id === "rf") { await api("/auth/reset", "POST", { token: f.dataset.token, password: f.elements.password.value }); toast("Password updated. Please log in."); setToken(null); disconnect(); me = null; mode = "login"; location.hash = ""; return go(); }
    if (f.id === "pf") { if (step < STEPS - 1) { step++; return show(); } const body = read(f); if (photoNew !== undefined) body.photo = photoNew || ""; me = { ...me, ...await api("/people/me", "PUT", body) }; photoNew = undefined; toast("Profile saved"); if (me.isAdmin) { location.replace("/admin.html"); return; } return to("profile"); }
    if (f.id === "mf") { const i = f.elements.text, t = f.dataset.to; const r = await api("/messages/" + t, "POST", { text: i.value }); i.value = ""; if (r.warning) toast(r.warning); await convoList(t); await thread(+t, true); }
    if (f.classList.contains("msg-edit-form")) { const t = f.dataset.to, mid = f.dataset.mid; const r = await api(`/messages/${t}/${mid}`, "PUT", { text: f.elements.text.value }); if (r.warning) toast(r.warning); await convoList(t); await thread(+t, true); toast("Message updated"); }
  } catch (x) { if (err) { err.style.color = ""; err.textContent = x.message; } if (f.matches?.(".auth, .wiz")) replay(f, "rm-shake"); toast(x.message, true); }
});
onEvent(async e => { // live events from the WebSocket
  if (!me) return; const [p, a] = route();
  if (e.type === "message") {
    const ty = $("#ty"); if (ty) ty.hidden = true;
    if (p === "chat" && +a === e.message.from) { await convoList(a); await thread(+a, true); } else { toast(`New message from ${e.from.name}`); badges(); if (p === "chat") convoList(a); }
  }
  if (e.type === "typing" && p === "chat" && +a === e.from) { const ty = $("#ty"); if (ty) { ty.hidden = false; clearTimeout(typingT); typingT = setTimeout(() => (ty.hidden = true), 3000); } }
  if (e.type === "read" && p === "chat" && +a === e.by) thread(+a, true);
  if ((e.type === "message_updated" || e.type === "message_deleted") && p === "chat" && (+a === e.message.from || +a === e.message.to)) { await convoList(a); await thread(+a, true); }
  if (e.type === "request") { toast(`${e.from.name} sent you a connection request`); badges(); if (p === "requests") go(); }
  if (e.type === "accepted" || e.type === "declined") { toast(e.type === "accepted" ? `${e.by.name} accepted your request. You can message them now.` : `${e.by.name} declined your request.`); badges(); if (p === "requests" || (p === "u" && +a === e.by.id)) go(); }
});
paintTheme(); paintSidebarToggle();
setInterval(() => { if (me) badges(); }, 10000);
const preStart = performance.now();
let preloaderDone = false;
async function finishPreloader() {
  if (preloaderDone) return;
  preloaderDone = true;
  const pre = $("#rm-preloader");
  if (reducedMotion() || !pre) {
    document.body.classList.remove("rm-preloading");
    document.body.classList.add("rm-ready");
    if (pre) pre.remove();
    runCounters();
    return;
  }
  const fontWait = document.fonts?.ready ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 700))]) : Promise.resolve();
  await fontWait;
  const wait = Math.max(0, 1180 - (performance.now() - preStart));
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  document.body.classList.remove("rm-preloading");
  document.body.classList.add("rm-ready");
  replay(app, "rm-view-enter");
  runCounters();
  pre.classList.add("is-leaving");
  const removePre = () => pre.remove();
  pre.addEventListener("transitionend", e => { if (e.target === pre) removePre(); }, { once: true });
  setTimeout(removePre, 700);
}
setTimeout(finishPreloader, 3500);
(async () => {
  if (token()) {
    try {
      me = await api("/auth/me");
      if (me?.isAdmin && validPhoneInput(me.phone)) { location.replace("/admin.html"); return; }
      if (!/^\+[1-9]\d{7,14}$/.test(String(me.phone||""))) location.hash = "#profile";
      await badges();
    } catch (e) { me = null; }
  }
  if (me) connect();
  await go();
  finishPreloader();
})();
