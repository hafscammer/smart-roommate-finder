// AI service: keyword + questionnaire tagging, and importance-weighted similarity matching.
const professionReader = require("./profession");
const TRAITS = ["sleep", "clean", "guests", "noise"], LABEL = { sleep: "Sleep schedule", clean: "Cleanliness", guests: "Guests", noise: "Noise level" };

function tags(u) {
  const t = [], b = String(u.bio || "").toLowerCase(), ns = /non-?smok|don.t smok|no smok/.test(b);
  if (u.smoke || (!ns && /smok|vape|cigar/.test(b))) t.push("Smoker");
  if (u.sleep >= 4 || /night|late|gamer|2 ?am/.test(b)) t.push("Night owl");
  if (u.sleep <= 2 || /early|morning|5 ?am|gym/.test(b)) t.push("Early bird");
  if (u.clean >= 4) t.push("Neat freak");
  if (u.clean <= 2) t.push("Easy-going");
  if (u.guests >= 4) t.push("Social host");
  if (u.guests <= 2 && u.noise <= 2) t.push("Quiet type");
  if (u.pets || /\b(dog|cat|pet)s?\b/.test(b)) t.push("Pet lover");
  if (/student|university|exam/.test(b)) t.push("Student");
  if (u.wfh || /remote|freelanc|work from home|works from home|developer/.test(b)) t.push("Remote worker");
  if (u.veg || /vegetarian|vegan/.test(b)) t.push("Vegetarian");
  if (/cook|chef|food/.test(b)) t.push("Foodie");
  return [...new Set(t)];
}

const sim = (a, b) => 1 - Math.abs(a - b) / 4;
function matchCore(me, o) {
  if (me.gender && o.gender && me.gender !== o.gender) return { s: 0, block: "gender preference" };
  if ((me.nosmoke && o.smoke) || (o.nosmoke && me.smoke)) return { s: 0, block: "smoking dealbreaker" };
  if ((me.nopets && o.pets) || (o.nopets && me.pets)) return { s: 0, block: "pets dealbreaker" };
  let n = 0, d = 0; const f = [];
  TRAITS.forEach(k => { const w = me.w[k], s = sim(me[k], o[k]); n += w * s; d += w; f.push([LABEL[k], s]); });
  const ov = Math.min(me.max, o.max) - Math.max(me.min, o.min), bs = ov >= 0 ? 1 : Math.max(0, 1 + ov / Math.max(me.max, 1));
  const cs = String(me.city).trim().toLowerCase() === String(o.city).toLowerCase() ? 1 : 0.2;
  const ps = (o.type === me.type ? 1 : 0.3) * 0.6 + (o.beds === me.beds ? 1 : 0.4) * 0.4;
  n += 3 * bs + 3 * cs + 2 * ps; d += 8;
  f.push(["Budget", bs], ["Location", cs], ["Property", ps]);
  f.sort((a, b) => b[1] - a[1]);
  return { s: Math.round((100 * n) / d), f };
}

const places = require("./places");
// Two-way score: how well they fit you, how well you fit them, and the average. Mirrors the Python service's response shape.
function match(me, o) {
  const a = matchCore(me, o); if (a.block) return a;
  const b = matchCore(o, me), them = b.block ? 0 : b.s;
  return { ...a, you: a.s, them, s: Math.round((a.s + them) / 2), rank: Math.round((a.s + them) / 2), area_km: places.km(me.area, o.area), commute_km: places.km(me.anchor, o.area), commute_km_rev: places.km(o.anchor, me.area) };
}

// ---- Python ML service client, with automatic fallback to the local rules above ----
const cfg = require("../config"), { pub } = require("../db");
async function http(path, body) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), cfg.aiTimeoutMs);
  try {
    const r = await fetch(cfg.aiUrl + path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: c.signal });
    if (!r.ok) throw new Error("AI service HTTP " + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
// Returns [{ tags, match }] aligned with `others`
async function enrich(me, others) {
  if (!others.length) return [];
  try { return (await http("/analyze", { me: { ...pub(me), taste: me.taste || undefined }, candidates: others.map(pub) })).results; }
  catch (e) { return others.map(o => ({ tags: topTags(o), persona: "", match: { ...match(me, o), engine: "rules" } })); }
}
// Keyword fallback (used when the Python service is offline). The patterns come from shared/lexicon.json, generated from ai-service/pipeline/rules.py
// and occupations.py by ai-service/tools/export_lexicon.py, so both implementations stay in sync.
const fs = require("fs"), nodePath = require("path"), SHARED = nodePath.join(__dirname, "..", "..", "shared");
const LEX = JSON.parse(fs.readFileSync(nodePath.join(SHARED, "lexicon.json"), "utf8")), OCC = JSON.parse(fs.readFileSync(nodePath.join(SHARED, "occupations.json"), "utf8")), OC = LEX.occupations;
const NEGRE = new RegExp(LEX.neg, "i"), CUERE = new RegExp(LEX.cue, "i"), NOTSMOKER = new RegExp(LEX.not_smoker, "i"), SENT = /(?<=[.!?;])\s+|\n+/;
const T2C = {}; Object.entries(OCC).forEach(([c, ts]) => ts.forEach(t => (T2C[t] = c)));
const TERMRE = new RegExp("\\b(" + Object.keys(T2C).sort((x, y) => y.length - x.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?:s|es)?\\b", "ig");
const GENERIC = new Set(OC.generic), STOP = new Set(OC.stop), FIRST_STOP = new Set(OC.first_stop), NON_HEADS = new Set(OC.non_heads);
const BAD_CTX = new RegExp("(?:\\b(?:my|his|her|their)\\s+(?:\\w+\\s+){0,2}(?:" + OC.rels.join("|") + ")\\b|looking for|prefer|roommate who|someone who|used to be|want to become|dream of|\\bnot an?)[^.;,]*$", "i");
const firstCue = (sentence, pats) => { // earliest cue that is not negated
  const hits = []; for (const [p, lvl] of pats) for (const m of sentence.matchAll(new RegExp(p, "ig"))) if (!NEGRE.test(sentence.slice(0, m.index))) hits.push([m.index, lvl]);
  return hits.sort((x, y) => x[0] - y[0])[0];
};
function jobsOf(text) { // gazetteer + "I am a ..." pattern + first-person guards (no classifier)
  const found = new Map(); let n = 0;
  for (const s of String(text).split(SENT)) {
    if (s.trim().length < 3) continue; const spans = [];
    for (const m of s.matchAll(TERMRE)) { spans.push([m.index, m.index + m[0].length]); const c = T2C[m[1].toLowerCase()]; if (!BAD_CTX.test(s.slice(0, m.index)) && !found.has(c)) found.set(c, ++n); }
    const um = new RegExp(OC.unk, "i").exec(s);
    if (um) {
      let words = um[2].split(/\s+/); const cut = words.findIndex((w, i) => i > 0 && STOP.has(w.toLowerCase())); if (cut > 0) words = words.slice(0, cut);
      const a = um.index + um[0].length - um[2].length, last = words[words.length - 1].toLowerCase(), first = words[0].toLowerCase();
      const ok = !(!um[1] && /^[A-Z]/.test(words[0])) && !FIRST_STOP.has(first) && !first.endsWith("ing") && !NON_HEADS.has(last) && words.some(w => w.length >= 4) && new RegExp(OC.suffix).test(last) && !spans.some(([x, y]) => a < y && a + words.join(" ").length > x) && !BAD_CTX.test(s.slice(0, a));
      if (ok) { const label = words.map((w, i) => (i ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(" "); if (!found.has(label)) found.set(label, ++n); }
    }
    for (const [p, label] of OC.verbs) if (new RegExp(p, "i").test(s) && !found.has(label)) found.set(label, ++n);
  }
  let out = [...found.keys()].sort((x, y) => GENERIC.has(x) - GENERIC.has(y) || found.get(x) - found.get(y));
  if (out.includes("Medical student") || out.includes("Teacher")) out = out.filter(l => l !== "Student");
  if (out.includes("Software developer")) out = out.filter(l => l !== "Engineer");
  return out;
}
function extractLocal(bio) {
  const text = String(bio || ""), sents = text.split(SENT).filter(s => s.trim()), traits = {}, importance = {};
  for (const k of ["sleep", "clean", "guests", "noise"]) {
    const pats = [[LEX.traits[k][0], 5], [LEX.traits[k][1], 1]]; let lvl = 3, cue = false;
    for (const s of sents) { const hit = firstCue(s, pats); if (hit) { lvl = hit[1]; cue = CUERE.test(s); break; } }
    traits[k] = lvl; importance[k] = lvl !== 3 && cue ? 5 : 3;
  }
  const flags = {}; for (const [k, p] of Object.entries(LEX.flags)) flags[k] = new RegExp(p, "i").test(text) ? 1 : 0;
  flags.smoke = new RegExp(LEX.smoke, "i").test(text) && !NOTSMOKER.test(text) && !flags.nosmoke ? 1 : 0;
  const prof = professionReader.read(text), jobs = prof.professions;
  return { traits, importance, flags, profession: prof.profession, professions: jobs, title: prof.title, occupations: prof.occupations,
    tags: topTags({ ...traits, ...flags, bio: text, profession: prof.profession }) };
}
async function extract(bio) { try { return await http("/extract", { bio }); } catch (e) { return { ...extractLocal(bio), engine: "rules" }; } }
// Fallback for the "1 to 2 tags" rule: rare, informative tags first; nothing unless there is a description (or a profession)
const RARE = ["Smoker", "Night owl", "Early bird", "Neat freak", "Social host", "Quiet type", "Pet lover", "Vegetarian", "Remote worker", "Foodie", "Student", "Easy-going"];
function topTags(u) {
  const has = String(u.bio || "").trim().length >= 8, prof = u.profession || "", all = has ? tags(u) : [];
  return [...(prof ? [prof] : []), ...RARE.filter(t => all.includes(t) && !(prof && t === "Student"))].slice(0, has ? 2 : 1);
}
async function tagsFor(u) { try { return (await http("/tags", { users: [u] })).tags[0]; } catch (e) { return topTags(u); } }
// People like this person: embeddings + personas + collaborative filtering in Python; lifestyle distance only as a fallback
async function similar(target, pool, k = 4) {
  try { return (await http("/similar", { target: pub(target), pool: pool.map(pub), k })).results; }
  catch (e) {
    const d = (a, b) => ["sleep", "clean", "guests", "noise"].reduce((s, x) => s + Math.abs(a[x] - b[x]), 0);
    return pool.map(p => ({ id: p.id, score: +(1 - d(target, p) / 16).toFixed(3), why: ["similar lifestyle"] })).sort((a, b) => b.score - a.score).slice(0, k);
  }
}
async function status() {
  try { const h = await http("/health"); return { engine: "python", label: h.label, metrics: h.metrics, trained_at: h.trained_at, n_real: h.n_real, public_data: h.public_data || {} }; }
  catch (e) { return { engine: "local", label: "Rule-based fallback (Python service offline)" }; }
}

// ---- Safety, price check and smart replies: ML service first, simple rules when it is offline ----
const MOD = { toxic: /\b(idiot|stupid|loser|worthless|trash|disgusting|pathetic)\b|shut up|i hate (you|people like you)|you will regret/i, scam: /western union|wire (the )?(money|deposit|advance)|gift cards?|crypto(currency)? payment|send (the )?(money|deposit) first|advance before (the )?viewing|click this link|guaranteed (investment )?returns/i, contact: /\+?\d[\d\s().-]{8,}\d|[\w.+-]+@[\w-]+\.[\w.-]+|whats ?app|telegram|instagram|snapchat|text me on|call me on|dm me/i };
const REASON = { toxic: "That message looks abusive, so it was not sent.", scam: "That message looks like a scam or a request for money, so it was not sent.", contact: "For your safety, avoid sharing phone numbers or other contact details before you have met." };
async function moderate(text) {
  try { return await http("/moderate", { text: String(text).slice(0, 1000) }); }
  catch (e) {
    const label = ["scam", "toxic", "contact"].find(k => MOD[k].test(text)) || "ok", action = label === "ok" ? "allow" : label === "contact" ? "warn" : "block";
    return { label, score: 0.9, action, reason: REASON[label] || "", engine: "rules" };
  }
}
const BASE = { faisalabad: 48000, lahore: 65000, islamabad: 80000, london: 1000, toronto: 1050 }, TYPEF = { room: 1, studio: 1.5, flat: 2, house: 2.8 };
async function rent(p) {
  try { return await http("/rent", p); }
  catch (e) {
    const known = BASE[String(p.city || "").trim().toLowerCase()], b = known || 250, beds = Math.max(1, +p.beds || 1), t = TYPEF[p.type] || 1;
    const mid = Math.round((b * t * (["flat", "house"].includes(p.type) ? 1 + 0.3 * (beds - 1) : 1) * (p.furn ? 1.12 : 1)) / 5) * 5;
    return { low: Math.round((mid * 0.8) / 5) * 5, mid, high: Math.round((mid * 1.25) / 5) * 5, known_city: !!known, engine: "rules" };
  }
}
const INTENTS = [["ask_movein", /move.?in|when (can|are) you (move|start)|how soon/i], ["ask_budget", /budget|how much|rent|price range|per month/i], ["ask_viewing", /viewing|\bmeet\b|video call|visit|see the (place|flat|room)/i], ["ask_rules", /smoke|pets?\b|guests?|noisy|dealbreaker|cook/i], ["ask_about", /about yourself|do for work|studying|looking for in a roommate|daily routine/i], ["thanks", /thanks|thank you|appreciate|cheers/i], ["greeting", /^(hi|hello|hey|good (morning|evening))\b/i]];
const SUG = { greeting: ["Hi! Nice to meet you.", "Hello! Thanks for connecting.", "Hey! How are you?"], ask_movein: ["I'm hoping to move in {movein}.", "I'm flexible on dates. What works for you?", "As soon as the room is free would be ideal."], ask_budget: ["My budget is ${min}-{max} per month.", "I can do up to ${max} per month.", "Does ${max} per month work for you?"],
  ask_viewing: ["I'd love to view it. Are you free this weekend?", "Could we do a video call first?", "Weekday evenings work best for me."], ask_rules: ["{rules}", "Happy to follow your house rules.", "What are your rules on guests and noise?"], ask_about: ["{about}", "I'm tidy, respectful and easy to live with.", "What are you looking for in a roommate?"],
  thanks: ["You're welcome!", "Happy to help.", "Anytime!"], other: ["Sounds good!", "Could you tell me more?", "Let me think and get back to you."] };
const fillSug = (t, me) => t.replace("{movein}", me.movein || "next month").replace("{min}", me.min || 0).replace("{max}", me.max || 0)
  .replace("{rules}", (me.smoke ? "I smoke outside" : "I don't smoke") + (me.pets ? " and I have pets." : " and I have no pets."))
  .replace("{about}", me.profession && me.city ? `I'm a ${me.profession.toLowerCase()} based in ${me.city}.` : "I'm a tidy, respectful person looking for a calm home.");
async function suggest(text, me) {
  try { return await http("/suggest", { text, me }); }
  catch (e) { const intent = (INTENTS.find(([, r]) => r.test(text)) || ["other"])[0]; return { intent, suggestions: SUG[intent].map(t => fillSug(t, me)), engine: "rules" }; }
}
// Taste Lab needs the Python service (no offline fallback on purpose: a rules-only "taste" would be a fake)
const tasteNext = (me, taste, mode) => http("/taste/next", { me, taste, mode, seed: Math.floor(Math.random() * 1e9) });
const tasteUpdate = (me, example, answer, taste) => http("/taste/update", { me, example, answer, taste });
const tasteExplain = taste => http("/taste/explain", { taste });
module.exports = { tags, topTags, match, enrich, tagsFor, similar, extract, status, moderate, rent, suggest, tasteNext, tasteUpdate, tasteExplain };
