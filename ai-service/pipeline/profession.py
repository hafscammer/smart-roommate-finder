"""Structured profession extraction shared conceptually with the Node fallback."""
import json, os, re
from . import occupations as O

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
R = json.load(open(os.path.join(ROOT, "shared", "profession_rules.json"), encoding="utf-8"))
ST = R["student"]
T2C = O.TERM2CANON
ACR, SPECIAL, ALIAS = set(R["acronyms"]), R["special_case"], R["title_alias"]
SENIOR = [(re.compile(p, re.I), label) for p, label in R["seniority"]]
EMPLOY = [(re.compile(p, re.I), label) for p, label in R["employment"]]
SIDE, SEEKING, GUARD = [re.compile(R[k], re.I) for k in ("side", "seeking", "past_or_other")]
STUDY, LEVEL = re.compile(ST["study_re"], re.I), re.compile(ST["level_re"], re.I)
STU_NOUN = re.compile(r"\b((?:[\w&/'-]+\s+){0,4})" + ST["noun"] + r"\b", re.I)
STU_CUES = [(re.compile(p, re.I), f) for p, f in ST["cues"]]
VERBS = [(re.compile(p, re.I), title, family) for p, title, family in R["verbs"]] + [(rx, label, label) for rx, label in O.VERB_CUES]
GENERIC = set(O.GENERIC)
STUDENT = {"Student", "Medical student"}
GENERIC_STUDENT = {"student", "college student", "university student", "high school student", "grad student", "graduate student", "phd student", "masters student", "master's student", "bachelor's student", "undergraduate", "undergrad", "postgraduate", "postgrad"}
LEVEL_WORDS, SKIP_WORDS, FIELD_STOP = (set(ST[k]) for k in ("level_words", "skip_words", "field_stop"))
FIELD_ALIAS = ST["field_alias"]
ORG_CAP = re.compile(R["org"]["capitalised"])
ORG_TYPED = re.compile(R["org"]["typed"], re.I)
ORG_CARRY = re.compile(R["org"]["carry"], re.I)
NOT_ORG = set(R["org"]["not_org"])
ORG_BARE = {"bank", "company", "firm", "hospital", "school", "clinic", "office", "shop", "store", "agency", "startup", "factory", "restaurant", "university", "college", "institute", "lab", "studio"}
GATED = []
for g in R["gated"]:
    aliases = "|".join(sorted((re.escape(a) for a in g["aliases"]), key=len, reverse=True))
    GATED.append((re.compile(r"\b" + R["work_verbs"] + r"\s+(?:an?\s+)?(" + aliases + r")\b", re.I), g))


def smart_case(term):
    out=[]
    for i, word in enumerate(term.split()):
        low=word.lower()
        out.append(SPECIAL.get(low) or (low.upper() if low in ACR else (low[:1].upper()+low[1:] if i == 0 else low)))
    return " ".join(out)


def field_of(words):
    kept=[]
    for word in words:
        if word.lower() in FIELD_STOP: break
        kept.append(word)
    if not kept: return ""
    value=" ".join(kept).lower().strip(" ,.-&/")
    if value in FIELD_ALIAS: return FIELD_ALIAS[value]
    if len(kept)==1 and value in {"engineering","law","business","medicine","design","arts"}: return value.title()
    return smart_case(value)


def student_detail(sentence, a, b):
    field=""
    for m in STU_NOUN.finditer(sentence):
        if m.start() <= b and m.end() >= a:
            words=[]
            for w in reversed(m.group(1).split()):
                if w.lower() in LEVEL_WORDS or w.lower() in SKIP_WORDS: break
                words.insert(0,w)
            field=field_of(words); break
    if not field:
        m=STUDY.search(sentence)
        if m: field=field_of(m.group(1).split())
    level=""
    m=LEVEL.search(sentence)
    if m:
        num, word, deg, deg2=m.groups()
        if num:
            n=int(num); suffix="th" if 10 <= n%100 <= 13 else {1:"st",2:"nd",3:"rd"}.get(n%10,"th"); level=f"{num}{suffix} year"
        elif word: level=word.title()+" year"
        else: level=(deg or deg2).lower()
    return field, level


def find_org(sentence):
    for m in ORG_CAP.finditer(sentence):
        name=m.group(1).strip(" .,'-")
        if name and name.split()[0].lower() not in NOT_ORG and m.start()>0: return name,m.start()
    m=ORG_TYPED.search(sentence)
    if m:
        name=re.sub(r"^(?:an?|the)\s+","",m.group(1).strip(),flags=re.I).lower()
        if name not in ORG_BARE: return name,m.start()
    return "",-1


class Reader:
    def __init__(self, model=None, thr=0.55): self.model,self.thr=model,thr

    def read(self, text):
        text=str(text or "")[:1000]; found=[]; order=0; offset=0
        for sentence in re.split(r"(?<=[.!?;])\s+|\n+",text):
            if len(sentence.strip())<3: offset += len(sentence)+1; continue
            candidates=[]
            for c in O.candidates(sentence):
                raw=sentence[c["a"]:c["b"]]
                if GUARD.search(sentence[:c["a"]]) or (c["label"] == "Student" and re.search(r"\b(?:looking|searching|hoping)\s+for\s+(?:an?\s+)?student\s+(?:roommate|flatmate|housemate)\b", sentence, re.I)): continue
                conf=0.8
                if self.model is not None:
                    try:
                        p=float(self.model.proba([O.ctx(sentence.lower(),c["a"],c["b"],c["kind"] )])[0])
                    except Exception: p=0.0
                    if p < self.thr: continue
                    conf=p
                candidates.append({"a":c["a"],"b":c["b"],"family":c["label"],"title":smart_case(raw),"raw":raw,"conf":conf,"src":c["kind"]})
            spans=[(c["a"],c["b"]) for c in candidates]
            for rx,g in GATED:
                for m in rx.finditer(sentence):
                    if g.get("only_if_near") and not re.search(g["only_if_near"],sentence,re.I): continue
                    a,b=m.start(1),m.end(1)
                    if GUARD.search(sentence[:a]) or any(a<y and b>x for x,y in spans): continue
                    candidates.append({"a":a,"b":b,"family":g["family"],"title":g["title"],"raw":sentence[a:b],"conf":0.82,"src":"gated"}); spans.append((a,b))
            for rx,title,family in VERBS:
                m=rx.search(sentence)
                if m and not GUARD.search(sentence[:m.start()]):
                    overlap = next((i for i, old in enumerate(candidates) if m.start()<old["b"] and m.end()>old["a"] and old["family"] == "Freelancer"), None)
                    if overlap is not None and family == "Designer":
                        old=candidates.pop(overlap); spans=[span for span in spans if span != (old["a"],old["b"])]
                    if not any(m.start()<y and m.end()>x for x,y in spans):
                        candidates.append({"a":m.start(),"b":m.end(),"family":family,"title":title,"raw":m.group(0),"conf":0.76,"src":"verb"}); spans.append(m.span())
            for rx,field in STU_CUES:
                m=rx.search(sentence)
                if m and not GUARD.search(sentence[:m.start()]) and not any(c["family"] in STUDENT for c in candidates):
                    candidates.append({"a":m.start(),"b":m.end(),"family":"Student","title":"Student","raw":m.group(0),"conf":0.7,"src":"cue","field":field}); break
            sm=STUDY.search(sentence)
            if sm and not GUARD.search(sentence[:sm.start()]) and re.search(r"\b(?:i|i'm|im|am|doing|currently|now)\b",sentence[:sm.start()] + " i",re.I) and field_of(sm.group(1).split()) and not any(c["family"] in STUDENT for c in candidates):
                candidates.append({"a":sm.start(),"b":sm.end(),"family":"Student","title":"Student","raw":sm.group(0),"conf":0.72,"src":"study"})
            org,opos=find_org(sentence)
            if org and candidates:
                c=min(candidates,key=lambda x:abs(opos-x["b"])); c["org"]=org; c["org_kind"]="institution" if c["family"] in STUDENT else "workplace"
            elif org and ORG_CARRY.search(sentence) and found:
                found[-1]["org"]=found[-1].get("org") or org; found[-1]["org_kind"]=found[-1].get("org_kind") or "workplace"
            for c in sorted(candidates,key=lambda x:x["a"]):
                left=sentence[:c["a"]]; right=sentence[c["b"]:]
                c["seniority"]=""; c["employment"]=""
                for rx,label in SENIOR:
                    hits=list(rx.finditer(" ".join(left.split()[-4:])))
                    if hits: c["seniority"]=label
                emp_text=" ".join(left.split()[-4:])+" | "+" ".join(right.split()[:3])
                for rx,label in EMPLOY:
                    if rx.search(emp_text): c["employment"]=label
                c["side"]=bool(SIDE.search(left[-28:])) or (c["src"] == "verb" and bool(re.search(r"\balso\b",left+" "+c["raw"],re.I)))
                if c["src"] == "verb" and re.search(r"\bfreelanc\w*",c["raw"],re.I): c["employment"] = c.get("employment") or "Freelance"
                c["status"]="seeking" if SEEKING.search(left) else "current"
                c["field"],c["level"]=student_detail(sentence,c["a"],c["b"]) if c["family"] in STUDENT else (c.get("field", ""),"")
                if c["family"] in STUDENT:
                    if c["family"]=="Medical student" or c["field"].lower() in ST["medical_fields"]: c["title"]="Medical student"
                    else: c["title"]=(c["field"]+" student") if c["field"] else "Student"
                if not c.get("org"): c["org"]=""
                if not c.get("org_kind"): c["org_kind"]=""
                c["span"]=[offset+c["a"],offset+c["b"]]; c["evidence"]=sentence.strip()[:140]
                c["confidence"]=round(min(.99,c["conf"] + (.04 if re.search(r"\b(?:i\s+am|i'm|im|as|work(?:s|ing)?\s+as|by\s+profession)\s+(?:an?\s+)?$",left,re.I) and c["src"] in ("gaz","unk") else 0)),2)
                c["order"]=order; order+=1; found.append(c)
            offset += len(sentence)+1
        if any(not c.get("weak") and c["family"] not in GENERIC for c in found): found=[c for c in found if not c.get("weak")]
        real=[c for c in found if c["family"] not in GENERIC]
        for c in list(found):
            if c["family"]=="Freelancer" and real:
                tgt=min(real,key=lambda x:abs(x["order"]-c["order"])); tgt["employment"]=tgt.get("employment") or "Freelance"; found.remove(c)
        merged={}
        for c in found:
            if c["family"] not in merged: merged[c["family"]]=c
            else:
                keep=merged[c["family"]]
                for k in ("seniority","employment","org","org_kind","field","level"):
                    if not keep.get(k) and c.get(k): keep[k]=c[k]
                keep["confidence"]=max(keep["confidence"],c["confidence"])
        recs=list(merged.values()); fams={r["family"] for r in recs}
        if "Software developer" in fams: recs=[r for r in recs if r["family"]!="Engineer"]
        if "Medical student" in fams: recs=[r for r in recs if r["family"]!="Student"]
        multi=len(recs)>1
        recs.sort(key=lambda r:(r["status"]=="seeking", bool(r["side"] and multi), r["family"] in GENERIC and r["family"] not in STUDENT, r["order"]))
        occupations=[]
        for r in recs[:4]:
            fam=r["family"]
            occupations.append({"title":r["title"],"family":fam,"raw":r["raw"],"kind":"student" if fam in STUDENT else "seeking" if r["status"]=="seeking" else "generic" if fam in GENERIC else "job","seniority":r.get("seniority",""),"employment":r.get("employment",""),"org":r.get("org",""),"org_kind":r.get("org_kind",""),"field":r.get("field",""),"level":r.get("level",""),"side":bool(r["side"] and multi),"status":r["status"],"confidence":r["confidence"],"span":r["span"],"evidence":r["evidence"]})
        # The profile-facing value must preserve the detected title (e.g. Data analyst, not its broad family Data scientist).
        # Keep `family` on each structured record for downstream grouping and compatibility.
        return {"occupations":occupations,"profession":occupations[0]["title"] if occupations else "","professions":[o["family"] for o in occupations[:2]],"profession_titles":[o["title"] for o in occupations[:2]],"title":occupations[0]["title"] if occupations else ""}
