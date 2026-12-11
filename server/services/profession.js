
// Structured profession reader for the offline (rule-based) path. It mirrors ai-service/pipeline/profession.py and reads the same

// shared/profession_rules.json, so a person gets the same title, seniority, employer, student field and side-job handling whether

// or not the Python service is running. The only difference: Python gates gazetteer matches with a context classifier, this uses a

// clause-aware guard instead (ai-service/tests/profession_cases.json is run against both).

const fs = require("fs"), path = require("path");

const SHARED = path.join(__dirname, "..", "..", "shared");

const load = f => JSON.parse(fs.readFileSync(path.join(SHARED, f), "utf8"));

const R = load("profession_rules.json"), OCC = load("occupations.json"), LEX = load("lexicon.json"), OC = LEX.occupations, ST = R.student;

const rx = (p, f = "i") => new RegExp(p, f), rxg = (p, f = "ig") => new RegExp(p, f);

const T2C = new Map(); Object.entries(OCC).forEach(([c, ts]) => ts.forEach(t => T2C.set(t, c)));

const TERM_RE = new RegExp("\\b(" + [...T2C.keys()].sort((x, y) => y.length - x.length).map(t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?:s|es)?\\b", "ig");

const SPLIT = /(?<=[.!?;])\s+|\n+/g;

const GENERIC = new Set(OC.generic), STOP = new Set(OC.stop), FIRST_STOP = new Set(OC.first_stop), NON_HEADS = new Set(OC.non_heads);

const UNK_RE = new RegExp(OC.unk, "ig"), JOB_SUFFIX = new RegExp(OC.suffix);

const ACR = new Set(R.acronyms), SPECIAL = R.special_case, ALIAS = R.title_alias;

const SENIOR = R.seniority.map(([p, l]) => [rxg(p), l]), EMPLOY = R.employment.map(([p, l]) => [rxg(p), l]);

const SIDE = rx(R.side), SEEKING = rx(R.seeking), GUARD = rx(R.past_or_other), CONJ = /\b(?:and|but|or|while|whereas)\b/i;

const ORG_CAP = rxg(R.org.capitalised, "g"), ORG_TYPED = rx(R.org.typed), ORG_CARRY = rx(R.org.carry);

const NOT_ORG = new Set(R.org.not_org), ORG_BARE = new Set(["bank", "company", "firm", "hospital", "school", "clinic", "office", "shop", "store", "agency", "startup", "factory", "restaurant", "university", "college", "institute", "lab", "studio"]);

const STUDY = rx(ST.study_re), LEVEL = rx(ST.level_re), STU_NOUN = new RegExp("\\b((?:[\\w&/'-]+\\s+){0,4})" + ST.noun + "\\b", "ig");

const LEVEL_W = new Set(ST.level_words), SKIP_W = new Set(ST.skip_words), FIELD_STOP = new Set(ST.field_stop), FIELD_ALIAS = ST.field_alias;

const STU_CUES = ST.cues.map(([p, f]) => [rx(p), f]);

const VERBS = [...R.verbs.map(([p, t, f]) => [rx(p), t, f]), ...OC.verbs.map(([p, l]) => [rx(p), l, l])];

const WEAK_TITLES = new Set(["IT professional", "Call centre agent", "Healthcare worker", "Finance professional", "Marketing professional", "Hospitality staff", "Retail staff", "Construction worker", "Legal professional", "Education professional"]);

const GATED = R.gated.map(g => [new RegExp("\\b" + R.work_verbs + "\\s+(?:an?\\s+)?(" + [...g.aliases].sort((x, y) => y.length - x.length).map(a => a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\b", "ig"), g]);

const GENERIC_STUDENT = new Set(["student", "college student", "university student", "high school student", "grad student", "graduate student", "phd student", "masters student", "master's student", "bachelor's student", "undergraduate", "undergrad", "postgraduate", "postgrad"]);

const STUDENT = new Set(["Student", "Medical student"]);

const FIRST_PERSON = /(?:\bi\s*am|\bi'm|\bim|\bas|work(?:s|ing)?\s+as|by\s+profession)\s+(?:an?\s+)?$/i;

const smartCase = term => term.split(/\s+/).filter(Boolean).map((w, i) => { const lw = w.toLowerCase(); return SPECIAL[lw] || (ACR.has(lw) ? lw.toUpperCase() : i === 0 ? lw[0].toUpperCase() + lw.slice(1) : lw); }).join(" ");

function titleOf(term) {

let t = term.toLowerCase().trim();

if (!T2C.has(t) && !(t in ALIAS)) for (const cut of [2, 1]) if (T2C.has(t.slice(0, -cut))) { t = t.slice(0, -cut); break; }

return ALIAS[t] || smartCase(t);

}

const tail = (left, n) => left.split(/\s+/).filter(Boolean).slice(-n).join(" ");

function lastHit(rules, text) {

let best = null;

for (const [r, lab] of rules) for (const m of text.matchAll(r)) { const end = m.index + m[0].length; if (!best || end >= best.end) best = { end, lab }; }

return best ? best.lab : "";

}

function fieldOf(words) {

const ws = []; for (const w of words) { if (FIELD_STOP.has(w.toLowerCase())) break; ws.push(w); }

if (!ws.length) return "";

const f = ws.join(" ").toLowerCase().replace(/^[ ,.\-&/]+|[ ,.\-&/]+$/g, "");

if (f in FIELD_ALIAS) return FIELD_ALIAS[f];

if (ws.length === 1 && ["engineering", "law", "business", "medicine", "design", "arts"].includes(f)) return f[0].toUpperCase() + f.slice(1);

return smartCase(f);

}

function levelOf(s) {

const m = LEVEL.exec(s); if (!m) return "";

const [, num, word, deg, deg2] = m;

if (num) return num + (["11", "12", "13"].includes(num.slice(-2)) ? "th" : { 1: "st", 2: "nd", 3: "rd" }[num.slice(-1)] || "th") + " year";

if (word) return word[0].toUpperCase() + word.slice(1).toLowerCase() + " year";

return (deg || deg2).toLowerCase();

}

function studentDetail(s, a, b) {

let field = "";

for (const m of s.matchAll(STU_NOUN)) if (m.index <= b && m.index + m[0].length >= a) {

const keep = []; for (const t of m[1].split(/\s+/).filter(Boolean).reverse()) { if (LEVEL_W.has(t.toLowerCase()) || SKIP_W.has(t.toLowerCase())) break; keep.unshift(t); }

field = fieldOf(keep); break;

}

if (!field) { const sm = STUDY.exec(s); if (sm) field = fieldOf(sm[1].split(/\s+/).filter(Boolean)); }

return [field, levelOf(s)];

}

function findOrg(s) {

for (const m of s.matchAll(ORG_CAP)) {

const name = m[1].replace(/^[ .,'-]+|[ .,'-]+$/g, "");

if (name && !NOT_ORG.has(name.split(/\s+/)[0].toLowerCase()) && m.index > 0) return [name, m.index];

}

const m = ORG_TYPED.exec(s);

if (m) { const name = m[1].trim().toLowerCase().replace(/^(?:an?|the)\s+/, ""); if (!ORG_BARE.has(name)) return [name, m.index]; }

return ["", -1];

}

function* sentences(text) {

let i = 0; for (const m of text.matchAll(SPLIT)) { yield [i, text.slice(i, m.index)]; i = m.index + m[0].length; } yield [i, text.slice(i)];

}

function unkCandidates(s, gaz) {

const out = [];

for (const m of s.matchAll(UNK_RE)) {

const art = m[1], phrase = m[2], pStart = m.index + m[0].length - phrase.length; let words = phrase.split(/\s+/);

if (!art && /^[A-Z]/.test(words[0])) continue;

const cut = words.findIndex((w, i) => i > 0 && STOP.has(w.toLowerCase())); if (cut > 0) words = words.slice(0, cut);

const f = words[0].toLowerCase(), l = words[words.length - 1].toLowerCase();

if (FIRST_STOP.has(f) || f.endsWith("ing") || NON_HEADS.has(l) || !words.some(w => w.length >= 4) || !JOB_SUFFIX.test(l)) continue;

const spans = [...phrase.matchAll(/\S+/g)].slice(0, words.length), a = pStart + spans[0].index, b = pStart + spans[spans.length - 1].index + spans[spans.length - 1][0].length;

if (gaz.some(c => a < c.b && b > c.a)) continue;

out.push({ a, b, family: smartLabel(s.slice(a, b)), kind: "unk" });

}

return out;

}

const smartLabel = x => x.split(/\s+/).map((w, i) => (i ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(" ");

function candidatesOf(s) {

const low = s.toLowerCase(), out = [], gaz = [];

for (const m of low.matchAll(TERM_RE)) gaz.push({ a: m.index, b: m.index + m[0].length, family: T2C.get(m[1]), kind: "gaz" });

for (const c of [...gaz, ...unkCandidates(s, gaz)]) {

if (GUARD.test(s.slice(0, c.a)) || (c.family === "Student" && /\b(?:looking|searching|hoping)\s+for\s+(?:an?\s+)?student\s+(?:roommate|flatmate|housemate)\b/i.test(s))) continue;

const raw = s.slice(c.a, c.b); out.push({ a: c.a, b: c.b, family: c.family, title: c.kind === "gaz" ? titleOf(raw) : c.family, raw, conf: 0.8, src: c.kind });

}

const taken = (a, b) => out.some(o => a < o.b && b > o.a);

for (const [r, g] of GATED) for (const m of s.matchAll(r)) {

if (g.only_if_near && !new RegExp(g.only_if_near, "i").test(s)) continue;

const a = m.index + m[0].length - m[1].length, b = a + m[1].length;

if (GUARD.test(s.slice(0, a)) || taken(a, b)) continue;

out.push({ a, b, family: g.family, title: g.title, raw: s.slice(a, b), conf: 0.8, src: "gated" });

}

for (const [r, title, family] of VERBS) {

const m = r.exec(s); if (!m) continue; const a = m.index, b = a + m[0].length;

if (!GUARD.test(s.slice(0, a))) {
    const genericOverlap = out.findIndex(o => a < o.b && b > o.a && o.family === "Freelancer");
    if (genericOverlap >= 0 && family === "Designer") out.splice(genericOverlap, 1);
    if (!taken(a, b)) out.push({ a, b, family, title, raw: s.slice(a, b), conf: 0.7, src: "verb", weak: WEAK_TITLES.has(title) && /work/.test(r.source) });
  }

}

for (const [r, field] of STU_CUES) {

const m = r.exec(s);

if (m && !GUARD.test(s.slice(0, m.index)) && !out.some(o => STUDENT.has(o.family))) out.push({ a: m.index, b: m.index + m[0].length, family: "Student", title: "Student", raw: m[0], conf: 0.65, src: "cue", field });

}

const sm = STUDY.exec(s);

if (sm && !GUARD.test(s.slice(0, sm.index)) && /\b(?:i|i'm|im|am|doing|currently|now)\b/i.test(s.slice(0, sm.index) + " i") && fieldOf(sm[1].split(/\s+/).filter(Boolean)) && !out.some(o => STUDENT.has(o.family)))

out.push({ a: sm.index, b: sm.index + sm[0].length, family: "Student", title: "Student", raw: s.slice(sm.index, sm.index + sm[0].length), conf: 0.7, src: "study" });

return out.sort((x, y) => x.a - y.a);

}

function enrich(s, off, c) {

const left = s.slice(0, c.a), right = s.slice(c.b);

c.seniority = lastHit(SENIOR, tail(left, 3));

c.employment = lastHit(EMPLOY, tail(left, 4) + " | " + right.trim().split(CONJ)[0].split(/\s+/).filter(Boolean).slice(0, 3).join(" "));

c.side = SIDE.test(left.slice(-28)) || (c.src === "verb" && /\balso\b/i.test(left + " " + c.raw));
  if (c.src === "verb" && /\bfreelanc\w*/i.test(c.raw)) c.employment = c.employment || "Freelance";

c.status = SEEKING.test(left) ? "seeking" : "current";

c.field = c.field || ""; c.level = "";

if (STUDENT.has(c.family)) {

const [f, lv] = studentDetail(s, c.a, c.b); c.field = f || c.field; c.level = lv;

const t = c.raw.toLowerCase();

if (!c.field && c.src === "gaz" && t.endsWith(" student") && !GENERIC_STUDENT.has(t)) c.field = smartCase(t.slice(0, -8));

if (ST.medical_fields.includes(c.field.toLowerCase()) || c.family === "Medical student") c.title = "Medical student";

else c.title = c.field ? c.field + " student" : "Student";

}

c.span = [off + c.a, off + c.b]; c.evidence = s.trim().slice(0, 140);

const explicit = FIRST_PERSON.test(left) || ["verb", "gated", "study", "cue"].includes(c.src);

c.confidence = Math.round(Math.min(0.99, c.conf + (explicit && (c.src === "gaz" || c.src === "unk") ? 0.04 : 0)) * 100) / 100;

return c;

}

function read(text) {

text = String(text || "").slice(0, 1000); let found = [], n = 0;

for (const [off, s] of sentences(text)) {

if (s.trim().length < 3) continue;

const cs = candidatesOf(s).map(c => enrich(s, off, c)), [org, opos] = findOrg(s);

if (org && cs.length) {

const c = cs.reduce((best, x) => (Math.abs(opos - x.b) < Math.abs(opos - best.b) ? x : best));

c.org = org; c.org_kind = STUDENT.has(c.family) ? "institution" : "workplace";

} else if (org && ORG_CARRY.test(s) && found.length) { const l = found[found.length - 1]; l.org = l.org || org; l.org_kind = l.org_kind || "workplace"; }

for (const c of cs) { c.order = ++n; found.push(c); }

}

if (found.some(c => !c.weak && !GENERIC.has(c.family))) found = found.filter(c => !c.weak);

const real = found.filter(c => !GENERIC.has(c.family));

for (const c of [...found]) if (c.family === "Freelancer" && real.length) {

const tgt = real.reduce((best, x) => (Math.abs(x.order - c.order) < Math.abs(best.order - c.order) ? x : best)); tgt.employment = tgt.employment || "Freelance"; found.splice(found.indexOf(c), 1);

}

const merged = new Map();

for (const c of found) {

if (!merged.has(c.family)) { merged.set(c.family, c); continue; }

const keep = merged.get(c.family); for (const f of ["seniority", "employment", "org", "org_kind", "field", "level"]) if (!keep[f] && c[f]) keep[f] = c[f];

keep.confidence = Math.max(keep.confidence, c.confidence);

}

let recs = [...merged.values()]; const fams = new Set(recs.map(r => r.family));

if (fams.has("Software developer")) recs = recs.filter(r => r.family !== "Engineer");

if (fams.has("Medical student")) recs = recs.filter(r => r.family !== "Student");

const multi = recs.length > 1, key = r => [r.status === "seeking", r.side && multi, GENERIC.has(r.family) && !STUDENT.has(r.family), r.order].map(Number);

recs.sort((x, y) => { const a = key(x), b = key(y); for (let i = 0; i < 4; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; });

const occupations = recs.slice(0, 4).map(r => ({

title: r.title, family: r.family, raw: r.raw, kind: STUDENT.has(r.family) ? "student" : r.status === "seeking" ? "seeking" : GENERIC.has(r.family) ? "generic" : "job",

seniority: r.seniority, employment: r.employment, org: r.org || "", org_kind: r.org_kind || "", field: r.field, level: r.level, side: !!r.side && multi,

status: r.status, confidence: r.confidence, span: r.span, evidence: r.evidence }));

// Keep the exact detected title in profile-facing fields; `family` remains available for broad grouping.
return { occupations, profession: occupations[0] ? occupations[0].title : "", professions: occupations.slice(0, 2).map(o => o.family), profession_titles: occupations.slice(0, 2).map(o => o.title), title: occupations[0] ? occupations[0].title : "" };

}

module.exports = { read };

