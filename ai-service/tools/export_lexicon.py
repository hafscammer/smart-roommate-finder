"""Writes shared/lexicon.json from the Python rules so the Node fallback (used when this service is offline) stays in sync.
Run from ai-service:  python tools/export_lexicon.py"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from pipeline import occupations as O, rules as R

lex = {"neg": R.NEG.pattern, "cue": R.CUE.pattern, "not_smoker": R.NOT_SMOKER.pattern,
       "traits": {**{k: [R.CUES[k][0].pattern, R.CUES[k][1].pattern] for k in ("sleep", "guests", "noise")}, "clean": [R.CLEAN_HI.pattern, R.CLEAN_LO.pattern]},
       "flags": {k: r.pattern for k, r in R.FLAG_RE.items()}, "smoke": r"\b(?:i smoke|smoker|vape|vaping|cigarettes?)\b|smoking is my",
       "occupations": {"generic": sorted(O.GENERIC), "stop": sorted(O.STOP), "first_stop": sorted(O.FIRST_STOP), "non_heads": sorted(O.NON_HEADS), "rels": O.RELS, "unk": O.UNK_RE.pattern,
                       "suffix": O.JOB_SUFFIX, "verbs": [[rx.pattern, label] for rx, label in O.VERB_CUES]}}
out = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "shared", "lexicon.json")
json.dump(lex, open(out, "w", encoding="utf-8"), indent=1); print("wrote", out)
