"""Scores a description reader on tests/heldout_descriptions.json: freely written text that was never used for development or tuning."""
import json, os
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def score(read, path=None):
    """`read(text)` -> {"traits": {...}, "flags": {...}, "profession": str}. Returns accuracy per attribute family and overall."""
    data = json.load(open(path or os.path.join(HERE, "tests", "heldout_descriptions.json"), encoding="utf-8"))
    fam = {"profession": [0, 0], "lifestyle": [0, 0], "habits": [0, 0]}; misses = []
    for d in data:
        out = read(d["text"])
        for k, v in d.items():
            if k == "text": continue
            if k == "profession": got, f = out.get("profession", ""), "profession"; ok = str(got).lower() == str(v).lower()
            elif k in ("sleep", "clean", "guests", "noise"): got, f = out["traits"][k], "lifestyle"; ok = got == v
            else: got, f = out["flags"][k], "habits"; ok = got == v
            fam[f][1] += 1; fam[f][0] += int(ok)
            if not ok: misses.append({"text": d["text"][:70], "field": k, "expected": v, "got": got})
    tot = [sum(x[0] for x in fam.values()), sum(x[1] for x in fam.values())]
    return {**{k: {"accuracy": round(a / max(n, 1), 3), "labels": n} for k, (a, n) in fam.items()}, "overall": {"accuracy": round(tot[0] / tot[1], 3), "labels": tot[1]}, "misses": misses}
