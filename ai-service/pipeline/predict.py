"""Inference: loads the saved artifacts (training automatically if they are missing or unreadable)."""
import json, os
import joblib, numpy as np, pandas as pd
from . import rules, synth, train
from .places import BY_CITY
from .taste import FEATS, Taste, sigmoid, vec
from .embed import has_text
from .features import FEATURES, GROUPS, baseline_score, pair_row
from .ranker import logit as _logit, stack_matrix
from .schema import FLAGS, TRAITS, block_reason, norm
from .profession import Reader as ProfessionReader


TEMP = 2.2   # display temperature: softens near-0/near-1 probabilities into a friendlier 0-100 score (ranking unchanged)


class Predictor:
    def __init__(self, models_dir=train.MODELS, **train_kw):
        self.dir, self.train_kw = models_dir, train_kw
        self.lock = __import__("threading").Lock()
        try:
            self._load()
        except Exception as e:                                # missing files or sklearn version mismatch
            print(f"[ai] no usable models ({type(e).__name__}); training now, this takes a few seconds...")
            train.run(self.dir, **train_kw); self._load()

    def _load(self):
        self.compat = joblib.load(os.path.join(self.dir, "compat.joblib"))
        self.tagm = joblib.load(os.path.join(self.dir, "tags.joblib"))
        self.extractor = joblib.load(os.path.join(self.dir, "extract.joblib"))
        self.mod = joblib.load(os.path.join(self.dir, "moderation.joblib"))
        self.occ = joblib.load(os.path.join(self.dir, "occupation.joblib"))
        self.profession_reader = ProfessionReader(self.occ)
        self.rentm = joblib.load(os.path.join(self.dir, "rent.joblib"))
        self.intent = joblib.load(os.path.join(self.dir, "replies.joblib"))
        for name in ("embed", "personas", "ranker", "collab"): setattr(self, {"embed": "emb"}.get(name, name), joblib.load(os.path.join(self.dir, name + ".joblib")))
        self.meta = json.load(open(os.path.join(self.dir, "meta.json")))

    def reload(self):
        self._load()

    def moderate(self, text):
        return self.mod.moderate(text)

    def rent(self, city, type_="room", beds=1, furn=0, area=""):
        return self.rentm.predict(city, type_, beds, furn, area)

    def suggest(self, text, me=None):
        return self.intent.suggest(text, me or {})

    @property
    def label(self):
        return f"Python ML ({self.meta['model']}, AUC {self.meta['metrics']['compat']['auc']:.2f})"

    def tags(self, users):
        """Every tag the model believes in (internal: feeds the compatibility model)."""
        return self.tagm.all([norm(u) for u in users]) if users else []

    def top_tags(self, users):
        """The 1-2 tags worth showing: ranked by probability x informativeness; none when there is nothing confident to say."""
        return self.tagm.top([norm(u) for u in users]) if users else []

    def extract(self, text):
        """Read a free-text self-description. Rules go first because they understand negation ("not a night owl"); the ML reader
        fills whatever they leave open. Occupations come from the gazetteer + context classifier."""
        text = str(text or "")[:1000]
        traits, imp, flags = self.extractor.extract(text)
        rt, ri, rf = rules.extract_rules(text)
        for k in traits:
            if rt[k] != 3: traits[k], imp[k] = rt[k], ri[k]
        flags = {f: int(rf[f] or flags[f]) for f in flags}
        if rules.NOT_SMOKER.search(text) or (flags["nosmoke"] and not rf["smoke"]): flags["smoke"] = 0
        prof = self.profession_reader.read(text)
        jobs = prof["professions"]
        return {"traits": traits, "importance": imp, "flags": flags, "profession": prof["profession"], "professions": jobs,
                "title": prof["title"], "occupations": prof["occupations"],
                "tags": self.top_tags([{**traits, **flags, "bio": text, "w": imp, "profession": prof["profession"]}])[0], "engine": "ml"}

    # ---- Taste Lab: personal preference learning with active questions ----
    NAMES = ["Hira", "Omar", "Lina", "Yusuf", "Mina", "Tariq", "Zoya", "Bilal", "Sana", "Ravi", "Anya", "Jonas", "Mei", "Leo", "Farah", "Idris", "Nora", "Karim", "Elif", "Sami"]

    def _example_pool(self, m, rng, k):
        pool = []
        for _ in range(k):
            e = {x: y for x, y in synth.gen_user(rng).items() if not x.startswith("_")}
            e["city"] = m["city"] or e["city"]; areas = [p["id"] for p in BY_CITY.get(e["city"], []) if p["kind"] == "area"]
            e.update(area=str(rng.choice(areas)) if areas else "", anchor="", profession="", name=str(rng.choice(self.NAMES)), age=int(rng.integers(20, 35)), id=-int(rng.integers(1, 10 ** 9)), movein="")
            pool.append(e)
        return pool

    def _taste_x(self, m, tm, examples):
        tags = self.tagm.all(examples)
        return np.array([vec(pair_row(m, e, tm, t)) for e, t in zip(examples, tags)])

    def taste_next(self, me, taste, mode="active", seed=0, k=40):
        """Pick the next made-up profile to show. mode: active (uncertainty sampling), thompson, random."""
        m = norm(me); t = Taste.from_dict(taste); rng = np.random.default_rng(seed); tm = self.tagm.all([m])[0]
        pool = self._example_pool(m, rng, k); X = self._taste_x(m, tm, pool)
        i = int(rng.integers(len(pool))) if mode == "random" else int(np.argmax(X @ t.sample(rng))) if mode == "thompson" else int(np.argmax(t.acquisition(X)))
        e = pool[i]; show = ["id", "name", "age", "city", "role", "type", "beds", "furn", "min", "max", "sleep", "clean", "guests", "noise", "smoke", "pets", "wfh", "veg", "nosmoke", "nopets", "w", "bio", "stay", "area", "anchor", "movein"]
        return {"example": {**{x: e[x] for x in show}, "tags": self.top_tags([e])[0]}, "mode": mode, "uncertainty": round(float(t.var(X[i:i + 1])[0]), 3), "guess": round(float(t.prob(X[i:i + 1])[0]), 3)}

    def taste_update(self, me, example, answer, taste):
        m = norm(me); e = norm(example); e["id"] = example.get("id"); t = Taste.from_dict(taste)
        x = self._taste_x(m, self.tagm.all([m])[0], [e])[0]; guess = float(t.prob(x)[0]); agreed = t.update(x, 1 if answer else 0)
        return {"taste": t.to_dict(), "agreed": bool(agreed), "guess": round(guess, 3), "explain": t.explain(), "accuracy": round(t.hit / max(t.n, 1), 3)}

    def taste_explain(self, taste):
        t = Taste.from_dict(taste); return {"explain": t.explain(), "n": t.n, "accuracy": round(t.hit / max(t.n, 1), 3)}

    def score(self, me, others):
        """Return (matches, tags) per candidate. tags = the 1-2 display tags. match = {s (mutual), you, them, rank, persona, f, km...} or {s: 0, block}."""
        m = norm(me); O = [norm(o) for o in others]
        full = self.tags(O); tm = self.tags([m])[0]; top = self.top_tags(O)
        E = self.emb.transform([m["bio"]] + [o["bio"] for o in O]); ht = [has_text(m["bio"])] + [has_text(o["bio"]) for o in O]
        bs = lambda k: float(E[0] @ E[k + 1]) if ht[0] and ht[k + 1] else float("nan")
        def persona(o):
            p = self.personas.assign(o); return p["name"] if p["show"] else ""
        res = [None] * len(O); live = []
        for i, o in enumerate(O):
            b = block_reason(m, o)
            if b: res[i] = {"s": 0, "block": b, "rank": -99.0, "persona": persona(o)}
            else: live.append(i)
        if live:
            X = pd.DataFrame([pair_row(m, O[i], tm, full[i], bs(i)) for i in live])[FEATURES]
            R = pd.DataFrame([pair_row(O[i], m, full[i], tm, bs(i)) for i in live])[FEATURES]       # the same pair from THEIR point of view
            lp, lq = _logit(self.compat.predict_proba(X)[:, 1]), _logit(self.compat.predict_proba(R)[:, 1])
            base = np.array([baseline_score(m, O[i]) for i in live])
            rk = self.ranker.score(stack_matrix(lp, lq, base, X)) if self.meta["metrics"]["ranking"]["choice"] == "ltr" else (lp + lq) / 2
            tz = me.get("taste") if isinstance(me, dict) else None; taste = Taste.from_dict(tz) if tz else None; tp = None
            if taste is not None and taste.n > 0:                                  # personal re-ranking grows with the number of answers (full weight after 12)
                pl = X[FEATS].to_numpy(float) @ taste.m; tp = taste.prob(X[FEATS].to_numpy(float)); rk = rk + min(1.0, taste.n / 12) * (pl - pl.mean())
            gain = {}
            for g, vals in GROUPS.items():                    # counterfactual: how much better if this factor were perfect?
                Xc = X.copy()
                for c, v in vals.items(): Xc[c] = np.where(X[c].isna(), np.nan, v)
                gain[g] = _logit(self.compat.predict_proba(Xc)[:, 1]) - lp
            no_km = X[["area_km", "commute_km", "commute_km_rev"]].isna().all(axis=1).to_numpy()
            sg = lambda z: int(round(100 / (1 + np.exp(-z / TEMP))))
            for k, i in enumerate(live):
                f = sorted(([g, round(float(1 - min(1.0, max(0.0, gain[g][k]) / 3.0)), 3)] for g in GROUPS if not (g == "Commute" and no_km[k])), key=lambda x: -x[1])
                res[i] = {"s": sg((lp[k] + lq[k]) / 2), "you": sg(lp[k]), "them": sg(lq[k]), "rank": round(float(rk[k]), 4), "persona": persona(O[i]), "f": f, "engine": "ml",
                          "area_km": _num(X["area_km"].iat[k]), "commute_km": _num(X["commute_km"].iat[k]), "commute_km_rev": _num(X["commute_km_rev"].iat[k])}
                if tp is not None and taste.n >= 6: res[i]["taste"] = {"s": int(round(100 * float(tp[k]))), "n": taste.n}
        return res, top

    def similar(self, target, pool, k=6):
        """People like this person: lifestyle and habit similarity, description similarity (LSA), same persona, and 'liked by the same
        users' (collaborative filtering) once enough real usage data exists. Missing signals are left out, not guessed."""
        t = norm(target); P = [norm(p) for p in pool]
        if not P: return []
        E = self.emb.transform([t["bio"]] + [p["bio"] for p in P]); ht = [has_text(t["bio"])] + [has_text(p["bio"]) for p in P]; pt = self.personas.assign(t); out = []
        for n, p in enumerate(P):
            if p["id"] is not None and p["id"] == t["id"]: continue
            life = 1 - sum(abs(t[x] - p[x]) for x in TRAITS) / 16; parts = [(0.45, life), (0.15, float(np.mean([t[f] == p[f] for f in FLAGS])))]; why = []
            if life >= 0.8: why.append("similar lifestyle")
            if ht[0] and ht[n + 1]:
                bio = max(0.0, float(E[0] @ E[n + 1])); parts.append((0.25, bio))
                if bio >= 0.5: why.append("describe themselves alike")
            pp = self.personas.assign(p); same = bool(pt["show"] and pp["show"] and pp["id"] == pt["id"]); parts.append((0.1, float(same)))
            if same: why.append("same persona")
            cf = self.collab.sim(t["id"], p["id"]) if self.collab.ok else None
            if cf is not None:
                parts.append((0.25, max(0.0, cf)))
                if cf >= 0.5: why.append("liked by similar people")
            out.append({"id": p["id"], "score": round(sum(w * v for w, v in parts) / sum(w for w, _ in parts), 3), "why": why})
        return sorted(out, key=lambda r: -r["score"])[:k]


def _num(x):
    return None if x != x else round(float(x), 1)
