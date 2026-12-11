"""Simulation study for Taste Lab. Each simulated person has hidden personal preferences (they care strongly about three of the 16
features and barely about the rest). We let each strategy ask n made-up profiles, answer with noisy labels from the hidden taste,
and measure how well the learned model predicts that person's answers on 200 unseen candidates. Compared: random questions,
active learning (uncertainty sampling) and Thompson sampling, plus the general compatibility model as a baseline."""
import numpy as np
from sklearn.metrics import roc_auc_score
from . import synth
from .features import pair_row
from .places import BY_CITY
from .schema import norm
from .taste import FEATS, PRIOR_M, Taste, sigmoid, vec

CHECKS = [0, 2, 4, 6, 8, 10, 15, 20, 30]


def _person(rng):
    w = rng.normal(0, 0.25, len(FEATS))
    for i in rng.choice(len(FEATS), 3, replace=False): w[i] = rng.choice([-1, 1]) * rng.uniform(2.0, 3.5)
    return w


def _cands(rng, me, k):
    out = []
    for _ in range(k):
        e = synth.gen_user(rng); e["city"] = me["city"]; areas = [p["id"] for p in BY_CITY.get(e["city"], []) if p["kind"] == "area"]; e["area"] = str(rng.choice(areas)) if areas else ""; out.append(e)
    return out


def _X(me, cs):
    return np.array([vec(pair_row(me, e, me["_tags"], e["_tags"])) for e in cs])


def run(n_users=60, n_questions=30, seed=1, pred=None):
    rng = np.random.default_rng(seed); res = {s: {c: {"auc": [], "agree": []} for c in CHECKS} for s in ("random", "active", "thompson")}; glob = []; prior_only = []; oracle = []
    for u in range(n_users):
        me = synth.gen_user(rng); w = _person(rng); test = _cands(rng, me, 200); Xt = _X(me, test)
        lo, hi = -10.0, 10.0
        for _ in range(30):                                          # intercept so about 40% of candidates are acceptable to this person
            mid = (lo + hi) / 2
            if sigmoid(Xt @ w + mid).mean() < 0.4: lo = mid
            else: hi = mid
        b = (lo + hi) / 2; truth = Xt @ w + b; lab = (rng.random(len(truth)) < sigmoid(truth)).astype(int)
        if len(set(lab)) < 2: continue
        if pred is not None: glob.append(roc_auc_score(lab, [r.get("you", 0) for r in pred.score({k: v for k, v in me.items() if not k.startswith("_")}, [{k: v for k, v in e.items() if not k.startswith("_")} for e in test])[0]]))
        prior_only.append(roc_auc_score(lab, Xt @ PRIOR_M)); oracle.append(roc_auc_score(lab, truth))
        for strat in res:
            t = Taste(); r2 = np.random.default_rng(seed * 1000 + u)
            for n in range(n_questions + 1):
                if n in CHECKS:
                    res[strat][n]["auc"].append(roc_auc_score(lab, Xt @ t.m)); res[strat][n]["agree"].append(float(((Xt @ t.m > 0) == (truth > 0)).mean()))
                if n == n_questions: break
                pool = _cands(r2, me, 40); X = _X(me, pool)
                i = int(r2.integers(len(pool))) if strat == "random" else int(np.argmax(X @ t.sample(r2))) if strat == "thompson" else int(np.argmax(t.acquisition(X)))
                t.update(X[i], int(r2.random() < sigmoid(X[i] @ w + b)))
    summ = lambda a: {"mean": round(float(np.mean(a)), 4), "ci95": round(float(1.96 * np.std(a) / np.sqrt(len(a))), 4)}
    out = {"people": len(prior_only), "questions": n_questions, "checkpoints": CHECKS, "prior_only_auc": summ(prior_only), "strategies": {s: {str(c): {"auc": summ(v["auc"]), "agree": summ(v["agree"])} for c, v in d.items()} for s, d in res.items()}}
    out["oracle_auc"] = summ(oracle)
    if glob: out["general_model_auc"] = summ(glob)
    return out
