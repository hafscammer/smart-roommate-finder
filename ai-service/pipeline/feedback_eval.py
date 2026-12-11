"""Evaluate real accept/decline feedback with a strict two-endpoint user-disjoint split.

Run after `npm run ai:export-interactions`:
  cd ai-service && python -m pipeline.feedback_eval
"""
import argparse, json, os, datetime
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score, brier_score_loss, accuracy_score, precision_score, recall_score
from .schema import norm
from . import train
from .features import pair_row, FEATURES

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def evaluate(path, out_dir=None, seed=29):
    with open(path, encoding="utf-8") as f:
        raw = json.load(f)
    rows = [r for r in raw if isinstance(r, dict) and isinstance(r.get("me"), dict) and isinstance(r.get("other"), dict) and r.get("label") in (0, 1)]
    ids = set()
    for r in rows:
        a, b = r["me"].get("id"), r["other"].get("id")
        if a is not None and b is not None: ids.update((str(a), str(b)))
    rng = np.random.default_rng(seed); ids = sorted(ids); rng.shuffle(ids); cut = int(.7 * len(ids)); train_ids, test_ids = set(ids[:cut]), set(ids[cut:])
    tr = [r for r in rows if str(r["me"].get("id")) in train_ids and str(r["other"].get("id")) in train_ids]
    te = [r for r in rows if str(r["me"].get("id")) in test_ids and str(r["other"].get("id")) in test_ids]
    cross = len(rows) - len(tr) - len(te)
    report = {"created_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(), "raw_interactions": len(rows), "unique_users": len(ids),
              "train_interactions": len(tr), "test_interactions": len(te), "cross_partition_interactions_excluded": cross,
              "split": "70/30 user-disjoint; both endpoints of every edge must belong to the same partition", "seed": seed}
    if len(tr) < 30 or len(te) < 20 or len({r["label"] for r in tr}) < 2 or len({r["label"] for r in te}) < 2:
        report["status"] = "insufficient_data"
        report["message"] = "Collect more genuine accepted and declined requests across more users. No performance metrics were calculated."
    else:
        users = [norm(r[k]) for r in tr for k in ("me", "other")]
        engine = train.fit_engine(users); emb = train.fit_embedder(users, seed)
        def frame(part):
            X, y = [], []
            for r in part:
                me, other = norm(r["me"]), norm(r["other"])
                tm, to = engine.all([me, other]); E = emb.transform([me["bio"], other["bio"]])
                bs = float(E[0] @ E[1]) if me["bio"].strip() and other["bio"].strip() else float("nan")
                X.append(pair_row(me, other, tm, to, bs)); y.append(int(r["label"]))
            import pandas as pd
            return pd.DataFrame(X)[FEATURES], np.asarray(y)
        Xtr, ytr = frame(tr); Xte, yte = frame(te)
        model = HistGradientBoostingClassifier(max_depth=4, learning_rate=.06, max_iter=180, l2_regularization=2, early_stopping=True, random_state=seed).fit(Xtr, ytr)
        p = model.predict_proba(Xte)[:, 1]; yh = p >= .5
        report.update({"status": "evaluated", "auc": round(float(roc_auc_score(yte, p)), 4), "brier": round(float(brier_score_loss(yte, p)), 4),
                       "accuracy": round(float(accuracy_score(yte, yh)), 4), "precision": round(float(precision_score(yte, yh, zero_division=0)), 4),
                       "recall": round(float(recall_score(yte, yh, zero_division=0)), 4), "positive_rate_test": round(float(yte.mean()), 4),
                       "note": "This measures prediction of one-sided request decisions, not mutual roommate success. It is meaningful only when the dataset contains enough distinct real users and both outcomes."})
    out_dir = out_dir or os.path.join(ROOT, "reports"); os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "feedback_evaluation.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)
    lines = ["# Real interaction feedback evaluation", "", f"Status: **{report['status']}**", "", "## Dataset and split"]
    lines += [f"- Raw valid interactions: {report['raw_interactions']}", f"- Unique users: {report['unique_users']}", f"- Training interactions: {report['train_interactions']}", f"- Test interactions: {report['test_interactions']}", f"- Cross-partition interactions excluded: {report['cross_partition_interactions_excluded']}", f"- Split: {report['split']}", ""]
    if report["status"] == "evaluated":
        lines += ["## Held-out results", "", "| Metric | Value |", "|---|---:|"] + [f"| {k} | {report[k]} |" for k in ("auc", "brier", "accuracy", "precision", "recall", "positive_rate_test")] + ["", report["note"]]
    else: lines += ["## Why no score is shown", "", report["message"], "", "No synthetic data is substituted for real outcomes in this report."]
    with open(os.path.join(out_dir, "FEEDBACK_EVAL.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print(f"Feedback evaluation: {report['status']} (train={report['train_interactions']}, test={report['test_interactions']})")
    return report

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--input", default=os.path.join(ROOT, "data", "interactions.json")); ap.add_argument("--seed", type=int, default=29)
    a = ap.parse_args(); evaluate(a.input, seed=a.seed)
