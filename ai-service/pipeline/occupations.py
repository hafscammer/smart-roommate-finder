"""Occupation reader. Candidates come from a gazetteer of about 400 job titles (shared/occupations.json) and from "I am a ..."
patterns (so jobs outside the list still work). A logistic regression then reads the words around each candidate and decides
whether it is the speaker's own occupation, not "my sister is a doctor", "looking for a student" or "I used to be a chef"."""
import json, os, re
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_union

_SHARED = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "shared", "occupations.json")
OCC = json.load(open(_SHARED, encoding="utf-8"))
TERM2CANON = {t: c for c, ts in OCC.items() for t in ts}
# Optional real-world vocabulary fetched from the CC0 Dictionary of Titles.
# It expands title coverage; it does not provide labelled first-person context.
_EXT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "external", "occupation_titles_cc0.json")
EXTERNAL_TITLE_COUNT = 0
if os.path.isfile(_EXT):
    try:
        for title in json.load(open(_EXT, encoding="utf-8")):
            title = re.sub(r"\s+", " ", str(title)).strip()
            if 2 <= len(title) <= 90 and 1 <= len(title.split()) <= 8 and title not in TERM2CANON:
                TERM2CANON[title.lower()] = title
                EXTERNAL_TITLE_COUNT += 1
    except (OSError, ValueError, TypeError):
        pass
GENERIC = {"Student", "Freelancer", "Intern", "Entrepreneur", "Retired", "Job seeker"}
TERM_RE = re.compile(r"\b(" + "|".join(sorted((re.escape(t) for t in TERM2CANON), key=len, reverse=True)) + r")(?:s|es)?\b", re.I)
SPLIT = re.compile(r"(?<=[.!?;])\s+|\n+")
TOK = re.compile(r"[a-z0-9']+|[,.;:!?()]")
CUE = r"(?:i\s*am|i'm|im|i\s+work\s+as|working\s+as|work\s+as|works\s+as|employed\s+as|my\s+(?:job|profession|occupation)\s+is|i\s+recently\s+became|i\s+started\s+as)"
UNK_RE = re.compile(r"\b" + CUE + r"\s+(an?\s+|the\s+)?([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*){0,2})", re.I)
STOP = {"at", "in", "for", "and", "but", "who", "that", "with", "from", "so", "because", "looking", "living", "working", "currently", "based", "new", "now", "still", "here", "there", "to", "of", "on", "by", "as", "while", "which", "when", "where"}
JOB_SUFFIX = r"(?:er|or|ist|ian|ant|ent|ic|ive|man|woman|ee|ar|ier|ect|ogist|smith|wright|ary|ter|cian|ess)$"
FIRST_STOP = STOP | {"home", "out", "away", "back", "busy", "tired", "happy", "free", "single", "moving", "from", "off", "up", "down", "studying", "learning", "trying", "going", "not", "very", "just", "really", "quite", "pretty", "bit", "little", "big", "huge", "kind", "sort", "lot", "non", "nobody", "someone", "also", "too", "always", "usually", "never", "no", "so", "a", "an", "the"}
NON_HEADS = {"person", "owl", "freak", "lover", "fan", "smoker", "guy", "girl", "type", "human", "being", "bird", "kid", "man", "woman", "couple", "soul", "one", "mess", "night", "morning", "introvert", "extrovert", "homebody", "foodie", "gamer",
             "vegetarian", "vegan", "parent", "friend", "nerd", "geek", "perfectionist", "dreamer", "traveller", "traveler", "reader", "listener", "worker", "learner", "player", "mum", "mom", "dad", "buff", "addict", "sleeper", "butterfly", "cat", "dog"}
VERB_CUES = [
    (re.compile(r"\bi\s+(?:teach|tutor|lecture)\b", re.I), "Teacher"),
    (re.compile(r"\bi\s+(?:run|own)\s+(?:my\s+own|a\s+small|a|an|my)\s+(?:\w+\s+){0,2}(?:business|shop|store|company|cafe|restaurant|bakery|startup|agency|studio)\b", re.I), "Entrepreneur"),
    (re.compile(r"\bi\s+study\b|\bi'm\s+studying\b|\bi\s+am\s+studying\b|\bstudying\s+(?:for|at|towards)\b", re.I), "Student"),
    (re.compile(r"\bi\s+drive\s+(?:a\s+|an\s+)?(?:taxi|cab|truck|bus|uber|lorry)\b", re.I), "Driver"),
    (re.compile(r"\bi\s+work\s+(?:at|in|for)\s+(?:a|an|the)\s+bank\b", re.I), "Banker"),
    (re.compile(r"\bi\s+design\s+(?:websites|apps|logos|buildings|clothes|interiors|graphics)\b", re.I), "Designer"),
]
CITIES = ["Lahore", "London", "Toronto", "Karachi", "Islamabad", "Faisalabad", "Manchester", "Dubai"]
NAMES = ["Sam", "Ali", "Maria", "Sara", "Ahmed", "Emma", "Noah", "Zain", "Ayesha", "Daniel"]
PLACES = ["hospital", "bank", "school", "startup", "factory", "restaurant", "agency", "university", "big company", "small firm"]
RELS = ["mother", "mom", "father", "dad", "sister", "brother", "friend", "cousin", "husband", "wife", "partner", "uncle", "aunt", "neighbour", "roommate", "boss", "girlfriend", "son"]
ADJ = ["pediatric", "senior", "junior", "full-time", "part-time", "qualified", "experienced", "registered", "sound", "freelance", "lead", "assistant"]
FILL = ["Looking for a room near the city.", "I love cooking.", "I'm easygoing.", "Moving next month.", "I keep a regular schedule.", "Looking for a friendly flat share."]
UNK_POS = ["locksmith", "sommelier", "glassblower", "beekeeper", "lifeguard", "florist", "jeweller", "upholsterer", "surveyor", "geologist", "botanist", "archivist", "curator", "zookeeper", "bricklayer", "roofer", "stonemason", "fisherman",
           "park ranger", "auctioneer", "actuary", "loan underwriter", "game tester", "systems analyst", "dispatcher", "dental hygienist", "optician", "audiologist", "caterer", "event planner", "wedding planner", "travel agent", "tour guide",
           "sound technician", "stage manager", "mathematician", "linguist", "economist", "ophthalmologist", "pathologist", "technologist", "pest controller", "printmaker", "welding inspector", "code reviewer", "release engineer"]
UNK_NEG = ["quiet person", "night owl", "morning person", "clean freak", "big fan", "pet lover", "non-smoker", "vegetarian", "homebody", "music lover", "early bird", "neat freak", "tidy person", "easy going guy", "social butterfly", "foodie", "gamer",
           "plant parent", "cat person", "dog person", "huge football fan", "coffee addict", "bit messy", "little shy", "laid back person", "calm and quiet person", "friendly person", "very organised person", "hard worker", "fast learner", "team player",
           "family man", "good listener", "bit of a perfectionist", "light sleeper", "heavy sleeper", "big reader", "proud mum", "single mom", "bit of a nerd", "movie buff", "chill person", "responsible adult", "cheerful soul", "tea lover"]

POS = ["I'm {art} {t}", "I am {art} {t}", "I work as {art} {t}", "currently working as {art} {t}", "I'm {art} {t} and I love my job", "I'm {art} {t} living in {city}", "I have been {art} {t} for {n} years", "{T} here, looking for a room",
       "As {art} {t}, I keep regular hours", "I'm {art} full-time {t}", "I started as {art} {t} last month", "Hi! I'm {name}, {art} {t} new to the city", "I work in {city} as {art} {t}", "my job is {t}", "by profession I'm {art} {t}",
       "{T}, {n} years old, looking for a quiet flat", "I'm {art} {t} at a {place}", "Working as {art} {t} at a {place}", "I recently became {art} {t}", "I'm {art} {t}, so I'm out most of the day", "{T} by trade, regular hours", "Hi, I'm {name}, {art} {adj} {t}",
       "{Adj} {t}, so I'm home late", "{Adj} {t} here", "I work {shift} as {art} {t}", "Currently {t}", "an early bird who works as {art} {t}", "{T} by day, {T2} by night", "Just finished my degree, now {t}", "Right now I'm {t}", "At the moment I'm {t}", "{T} at the moment", "Now {t}", "I work at a {place} as {art} {t}", "{T}. Looking for a flat share", "I'm {name}, {art} {t}",
       "I'm {art} {t} but not {art} gamer", "Hi, {art} {t} here", "{name} here, {art} {t}", "I'm just {art} regular {t}", "I'm {art} proud {t}", "I'm still {art} {t}", "I'm only {art} {t} but I try", "I'm {art} {adj} {t}", "Honestly I'm just {art} {t}"]
NEG = ["My {rel} is {art} {t}", "Looking for a roommate who is {art} {t}", "I'd prefer {art} {t} as a roommate", "I used to be {art} {t}", "I want to become {art} {t}", "I'm not {art} {t}", "My last roommate was {art} {t}", "I love {t}s", "I hate {t}s",
       "My {rel} works as {art} {t}", "I'm looking to live with {art} {t}", "It would be great if you are {art} {t}", "I dream of being {art} {t}", "I'm dating {art} {t}", "{Art} {t} lives upstairs", "I'm friends with {art} {t}", "Not {art} {t}, just a regular person",
       "My {rel} is {art} {t}, I'm just a regular person", "Ideally my roommate is {art} {t}", "I'm hoping to find {art} {t} to share with", "My {rel} was {art} {t} before he retired", "I admire {t}s", "I was {art} {t} years ago"]


def _art(t):
    return "an" if t[0].lower() in "aeiou" else "a"


def _title(s):
    return " ".join(w.capitalize() if i == 0 else w.lower() for i, w in enumerate(s.split()))


def ctx(low, a, b, kind):
    left = TOK.findall(low[max(0, a - 60):a])[-5:]; right = TOK.findall(low[b:b + 50])[:4]
    return " ".join(left or ["<s>"]) + " [occ] " + " ".join(right or ["</s>"]) + " kind_" + kind + " cand_" + re.sub(r"\W+", "_", low[a:b])


def _unk_span(s, m):
    art, phrase = m.group(1), m.group(2); words = phrase.split()
    if not art and words[0][0].isupper(): return None                      # a name: "I'm Maria"
    cut = next((i for i, w in enumerate(words) if i > 0 and w.lower() in STOP), len(words)); words = words[:cut]
    if not words or words[0].lower() in FIRST_STOP or words[0].lower().endswith("ing") or words[-1].lower() in NON_HEADS or not any(len(w) >= 4 for w in words): return None
    if not re.search(JOB_SUFFIX, words[-1].lower()): return None   # looks like a job title
    a = m.start(2); b = a + len(phrase.split(None, len(words))[len(words) - 1]) if False else None
    spans = [x.span() for x in re.finditer(r"\S+", phrase)][:len(words)]
    return a + spans[0][0], a + spans[-1][1]


def candidates(s):
    low = s.lower(); out = [{"a": m.start(), "b": m.end(), "label": TERM2CANON[m.group(1).lower()], "kind": "gaz"} for m in TERM_RE.finditer(low)]
    for m in UNK_RE.finditer(s):
        sp = _unk_span(s, m)
        if sp and not any(sp[0] < c["b"] and sp[1] > c["a"] for c in out): out.append({"a": sp[0], "b": sp[1], "label": _title(s[sp[0]:sp[1]]), "kind": "unk"})
    return out


def make_data(n=9000, seed=5, hold_terms=frozenset()):
    """Synthetic sentences with the candidate's true status. Terms in hold_terms are used only for evaluation."""
    rng = np.random.default_rng(seed); terms = sorted(t for t in TERM2CANON if t not in hold_terms); X, y, T = [], [], []
    VERBY = ["I love to cook", "I like loud music while I cook", "I cook every night", "I cook for my friends", "when I cook I play music", "I cook a lot at home", "I advocate for clean energy", "I advocate for animal rights", "I tutor myself with videos", "I cook and clean"]
    for _ in range(n):
        if rng.random() < 0.06:                                                  # hobby verbs that are also job titles are not occupations
            s = str(rng.choice(VERBY)) + "."
            for c in candidates(s): X.append(ctx(s.lower(), c["a"], c["b"], c["kind"])); y.append(0); T.append(c["label"].lower())
            continue
        if rng.random() < 0.1:                                                   # contrast: someone else has one job, the speaker another
            ta, tb = str(rng.choice(terms)), str(rng.choice(terms)); rel = str(rng.choice(RELS))
            s = str(rng.choice(["My {rel} is {aa} {ta}, but I'm {ab} {tb}.", "My {rel} is {aa} {ta}. I'm {ab} {tb}.", "I'm {ab} {tb}, my {rel} is {aa} {ta}.", "My {rel} is {aa} {ta}, I'm just {ab} regular {tb}."])).format(rel=rel, aa=_art(ta), ab=_art(tb), ta=ta, tb=tb)
            for part in SPLIT.split(s):
                for c in candidates(part):
                    word = part.lower()[c["a"]:c["b"]].rstrip("se")
                    for tt, lab in ((ta, 0), (tb, 1)):
                        if word == tt.lower().rstrip("se"): X.append(ctx(part.lower(), c["a"], c["b"], c["kind"])); y.append(lab); T.append(tt)
            continue
        r = rng.random(); kind = "gaz" if r < 0.72 else "unk"
        if kind == "gaz": t = str(rng.choice(terms)); positive = rng.random() < 0.58
        else: positive = rng.random() < 0.4; t = str(rng.choice(UNK_POS if positive else UNK_NEG))
        tmpl = str(rng.choice(POS if positive else NEG)) if (kind == "gaz" or not positive) else str(rng.choice([x for x in POS if "{T}" not in x and "{Adj}" not in x and "{T2}" not in x]))
        if kind == "unk" and not positive: tmpl = str(rng.choice(["I'm {art} {t}", "I am {art} {t}", "I'm {art} {t} and I love cooking", "Hi! I'm {art} {t}", "I'm {art} {t}, looking for a room"]))
        t2 = str(rng.choice(terms)); adj = str(rng.choice(ADJ))
        s = tmpl.format(art=_art(t), Art=_art(t).capitalize(), t=t, T=t.capitalize(), T2=t2, Adj=adj.capitalize(), adj=adj, rel=str(rng.choice(RELS)), city=str(rng.choice(CITIES)), name=str(rng.choice(NAMES)),
                        place=str(rng.choice(PLACES)), n=int(rng.integers(2, 12)), shift=str(rng.choice(["night shifts", "evenings", "weekends"]))) + "."
        if rng.random() < 0.3: s = s + " " + str(rng.choice(FILL)) if rng.random() < 0.5 else str(rng.choice(FILL)) + " " + s
        for part in SPLIT.split(s):
            for c in candidates(part):
                if part.lower()[c["a"]:c["b"]].rstrip("se") == t.lower().rstrip("se") or part.lower()[c["a"]:c["b"]] == t.lower():
                    X.append(ctx(part.lower(), c["a"], c["b"], c["kind"])); y.append(int(positive)); T.append(t)
    return X, np.array(y), T


class OccupationModel:
    def fit(self, X, y):
        self.vec = make_union(TfidfVectorizer(ngram_range=(1, 3), token_pattern=r"\S+", sublinear_tf=True, min_df=2), TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=3, max_features=30000))
        self.clf = LogisticRegression(C=6, max_iter=3000, class_weight="balanced").fit(self.vec.fit_transform(X), y); return self

    def proba(self, X):
        return self.clf.predict_proba(self.vec.transform(X))[:, 1]

    def read(self, text, thr=0.55):
        """Occupation labels the speaker claims, real professions first (in order of appearance), then Student/Freelancer/etc."""
        found = {}; n = 0
        for sent in SPLIT.split(str(text)):
            s = sent.strip()
            if len(s) < 3: continue
            low = s.lower(); cs = candidates(s)
            if cs:
                for c, p in zip(cs, self.proba([ctx(low, c["a"], c["b"], c["kind"]) for c in cs])):
                    n += 1
                    if p >= thr and c["label"] not in found: found[c["label"]] = n
            for rx, label in VERB_CUES:
                if rx.search(s) and label not in found: found[label] = n + 1
        labels = sorted(found, key=lambda l: (l in GENERIC, found[l]))
        if "Medical student" in labels or "Teacher" in labels: labels = [l for l in labels if l != "Student"]
        if "Software developer" in labels: labels = [l for l in labels if l != "Engineer"]
        return labels


def rules_only(text):
    """Gazetteer with simple first-person cues and no classifier (the Node fallback uses the same idea)."""
    out = []
    for s in SPLIT.split(str(text)):
        if re.search(r"\b(?:my|his|her|their)\s+(?:\w+\s+){0,2}?(?:" + "|".join(RELS) + r")\b|looking\s+for|prefer|roommate\s+who|someone\s+who|used\s+to|want\s+to\s+become|not\s+an?\b", s, re.I): continue
        for c in candidates(s):
            if c["label"] not in out: out.append(c["label"])
    return sorted(out, key=lambda l: l in GENERIC)
