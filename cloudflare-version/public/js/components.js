export const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const P = { moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z", sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4", spark: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z", home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10", search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3", bell: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0", chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z", user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "flask-conical": "M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 22h11.6a2 2 0 0 0 1.7-3.5L14 9V3M8 15h8", sparkles: "M12 3l1.5 5.5L19 10l-5.5 1.5L12 17l-1.5-5.5L5 10l5.5-1.5zM19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z", heart: "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21.2l7.8-7.7 1-1.1a5.5 5.5 0 0 0 0-7.8z", "panel-left-open": "M3 4h18v16H3zM9 4v16M14 9l3 3-3 3", "panel-left-close": "M3 4h18v16H3zM15 4v16M10 9l-3 3 3 3", edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z", trash: "M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6" };
export const ic = n => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]}"/></svg>`;
export const TYPE = { room: "Room", flat: "Flat", house: "House", studio: "Studio" };
export const IMP = [[1, "Nice to have"], [3, "Important"], [5, "Must-have"]];
export const TR = [
  { k: "sleep", q: "Daily rhythm", o: [[1, "Early bird"], [3, "Flexible"], [5, "Night owl"]] },
  { k: "clean", q: "Tidiness", o: [[1, "Relaxed"], [3, "Tidy"], [5, "Spotless"]] },
  { k: "guests", q: "Guests at home", o: [[1, "Rarely"], [3, "Sometimes"], [5, "Often"]] },
  { k: "noise", q: "Noise level", o: [[1, "Quiet"], [3, "Balanced"], [5, "Lively"]] }];
export const snap = v => (v <= 2 ? 1 : v >= 4 ? 5 : 3);
export const lbl = (k, v) => TR.find(t => t.k === k).o.find(x => x[0] === snap(v))[1];
export const hue = s => [...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) * 47 % 360;
export const avatar = (u, c = "") => { const ok = u.photo && /^(\/photos\/|https:\/\/|data:image\/)/.test(u.photo), initial = esc((u.name || "?")[0].toUpperCase()), eager = /chat-avatar|thread-avatar|mast-avatar/.test(c); return `<div class="av ${c}" style="--h:${hue(u.name)}"><span class="av-fallback">${initial}</span>${ok ? `<img src="${esc(u.photo)}" alt="${esc(u.name || "Profile photo")}" loading="${eager ? "eager" : "lazy"}" decoding="async" onerror="this.remove();this.parentElement.classList.add('av-broken')">` : ""}</div>`; };
export const chips = a => a.length ? a.map(t => `<span class="chip">${esc(t)}</span>`).join("") : '<span class="mu">No tags yet</span>';
export const scol = m => m.block ? "var(--bad)" : m.s >= 75 ? "var(--pr)" : m.s >= 50 ? "var(--ac)" : "var(--bad)";
export const ring = m => `<div class="ring" style="--c:${scol(m)};--p:${m.block ? 0 : m.s}"><b>${m.block ? "-" : m.s + "%"}</b></div>`;
export const why = m => m.block ? `<span class="bad">Blocked: ${m.block}</span>` : `Strong on ${m.f.slice(0, 2).map(x => x[0].toLowerCase()).join(" and ")}. Weakest: ${m.f[m.f.length - 1][0].toLowerCase()}.`;
export const seg = (name, list) => `<div class="seg" role="radiogroup">${list.map(([v, l]) => `<label class="opt"><input type="radio" name="${name}" value="${v}"><span>${l}</span></label>`).join("")}</div>`;
export const tog = (name, l) => `<label class="opt"><input type="checkbox" name="${name}" value="1"><span>${l}</span></label>`;
export const LV = { sleep: { 1: "Early bird", 5: "Night owl" }, clean: { 1: "Relaxed about mess", 5: "Spotless" }, guests: { 1: "Rarely has guests", 5: "Loves hosting" }, noise: { 1: "Prefers quiet", 5: "Lively home" } };
export const chipsOf = m => [
  ...(m.profession ? [{ l: m.profession, c: "job" }] : []),
  ...TR.filter(t => LV[t.k][snap(m[t.k])]).map(t => ({ l: LV[t.k][snap(m[t.k])] + (snap((m.w || {})[t.k]) === 5 ? " · must-have" : ""), c: "life" })),
  ...[["smoke", "Smoker"], ["pets", "Has pets"], ["wfh", "Works from home"], ["veg", "Vegetarian"]].filter(([k]) => m[k]).map(([, l]) => ({ l, c: "habit" })),
  ...[["nosmoke", "No smokers"], ["nopets", "No pets"]].filter(([k]) => m[k]).map(([, l]) => ({ l, c: "deal" }))];
export const chipsHtml = a => a.map(c => `<span class="chip ${c.c}">${esc(c.l)}</span>`).join("");

export const radar = (o, me) => {
  const Cx = 150, Cy = 130, R = 78, ax = [[0, -1], [1, 0], [0, 1], [-1, 0]], pt = (i, r) => `${Cx + ax[i][0] * R * r},${Cy + ax[i][1] * R * r}`, rv = v => 0.15 + 0.85 * (snap(v) - 1) / 4;
  const poly = u => TR.map((t, i) => pt(i, rv(u[t.k]))).join(" "), lab = [[Cx, Cy - R - 12, "middle"], [Cx + R + 8, Cy + 4, "start"], [Cx, Cy + R + 20, "middle"], [Cx - R - 8, Cy + 4, "end"]];
  return `<svg class="rd" viewBox="0 0 300 260" role="img" aria-label="Lifestyle radar: ${esc(o.name)} compared with you">${[0.33, 0.66, 1].map(r => `<polygon class="gr" points="${ax.map((_, i) => pt(i, r)).join(" ")}"/>`).join("")}${ax.map((a, i) => `<line class="ax" x1="${Cx}" y1="${Cy}" x2="${Cx + a[0] * R}" y2="${Cy + a[1] * R}"/>`).join("")}<polygon class="rd-them" points="${poly(o)}"/><polygon class="rd-you" points="${poly(me)}"/>${TR.map((t, i) => `<text x="${lab[i][0]}" y="${lab[i][1]}" text-anchor="${lab[i][2]}">${t.q}</text>`).join("")}</svg>`;
};
export const distText = m => m.commute_km != null ? `${m.commute_km} km commute` : m.area_km != null ? `${m.area_km} km away` : m.commute_km_rev != null ? `${m.commute_km_rev} km commute for them` : "";
export const cmpPanel = (o, m, me) => {
  const d = k => Math.abs(snap(o[k]) - snap(me[k])) / 2, cls = ["f-ok", "f-mid", "f-bad"], txt = ["Same", "Close", "Different"];
  const tiles = m.block ? `<p class="bad">Blocked: ${m.block}</p>` : `<div class="tiles">${m.f.map(([l, s]) => `<div class="tile ${s >= 0.8 ? "t-hi" : s >= 0.5 ? "t-mid" : "t-lo"}"><b>${Math.round(s * 100)}%</b><small>${l}</small></div>`).join("")}</div>`;
  return `<div class="cmpgrid"><div>${radar(o, me)}<div class="legend"><span class="lg">${esc(o.name)}</span><span class="lg you">You</span></div></div><div><h3 style="margin-top:0">How your lifestyles line up</h3>${m.you != null && !m.block ? `<p class="mu" style="margin-top:0">They fit you <b>${m.you}%</b> · you fit them <b>${m.them}%</b>. The overall score averages both views.</p>` : ""}${tiles}<div class="fits">${TR.map(t => `<span class="fit ${cls[d(t.k)]}"><i></i>${t.q}: ${txt[d(t.k)]}</span>`).join("")}</div><p class="mu"><small>Scored by the ${m.engine === "ml" ? "Python ML model" : "rule-based fallback"}. Each tile shows how well that factor fits; low tiles hold the match back.</small></p></div></div>`;
};
export const complete = u => { const c = [u.name, u.gender, u.city, (u.bio || "").length >= 20, u.movein, u.done, u.max > 0]; return Math.round(100 * c.filter(Boolean).length / c.length); };

export const card = o => { const m = o.match, photo = o.photo && /^(\/photos\/|https:\/\/|data:image\/)/.test(o.photo); return `<article class="card" data-go="u/${o.id}"><div class="cb" style="--h:${hue(o.name)}">${photo ? `<img class="card-cover-photo" src="${esc(o.photo)}" alt="${esc(o.name)}" loading="lazy">` : `<div class="cover-initials">${esc((o.name || "?").split(/\s+/).map(x => x[0]).slice(0,2).join(""))}</div>`}${o.publicView ? "" : `<div class="cover-score">${ring(m)}</div>`}</div>
<div class="ch">${avatar(o)}<div class="card-person-meta"><b>${esc(o.name)}${o.age ? `, ${o.age}` : ""}</b><span class="card-role ${o.role === "host" ? "is-host" : "is-seeker"}">${o.role === "host" ? "Has a place" : "Looking for a place"}</span><small class="mu">${esc(o.city || "No city yet")}</small></div></div>
<div class="body"><div class="facts"><span>${o.role === "host" ? "Offering" : "Seeking"} ${TYPE[o.type].toLowerCase()}</span><span>${o.beds} bed</span><span>${window.rmMoney ? window.rmMoney(o.min) : o.min}-${window.rmMoney ? window.rmMoney(o.max) : o.max}</span>${distText(m) ? `<span>${esc(distText(m))}</span>` : ""}${m.taste ? `<span>Your taste ${m.taste.s}%</span>` : ""}</div><div>${chips(o.tags.slice(0, 4))}</div><small class="mu">${why(m)}</small></div>
<div class="ca"><small class="mu">View profile</small>${o.publicView ? "" : `<button class="g ic ${o.saved ? "on" : ""}" data-act="save" data-id="${o.id}" aria-label="Save ${esc(o.name)}" aria-pressed="${!!o.saved}">${ic("heart")}</button>`}</div></article>`; };
