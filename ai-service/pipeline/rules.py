"""Keyword lexicon with negation handling. In the product the rules go first (they understand "not a night owl") and the ML reader
fills whatever they leave open. server/services/ai.js mirrors them as the fallback when the Python service is offline."""
import re
from .schema import TRAITS

S = lambda p: re.compile(p, re.I)
SPLIT = re.compile(r"(?<=[.!?;])\s+|\n+")
NEG = re.compile(r"(?:\bnot\b|n't\b|\bnever\b|\bno\b|\bwithout\b|\bnone\b)[^.;,!?]{0,20}$", re.I)
CUES = {
    "sleep": (S(r"night owl|stay up late|up late|sleep (?:very |in )?late|late[- ]night|after midnight|home late|out late|late nights?|nights out|slow mornings|(?:until|till) (?:late|midnight|\d{1,2} ?am|the early hours)|\b[1-3] ?am\b|night[ -]shifts?|sleep (?:in|during) the day|late at night|(?:till|until) [1-3]\b|games? at night|work late|nocturnal|insomniac"),
              S(r"early (?:riser|bird|mornings?|nights?|alarm)|morning person|bed (?:before|by) (?:\d+|nine|ten|eleven)\b|up at [4-6]\b|out early|\b[4-6] ?am\b|gym at [4-7]|in bed (?:by|early)|bed early|early to bed|dawn|up with the sun|wake up early|\blark\b")),
    "guests": (S(r"\bhost(?:ing)?\b|friends over|people over|full of people|parties|game nights?|dinner parties|visit all the time|always friends|entertain|having (?:\w+ ){0,2}over|guests (?:often|all the time)|social person|\bsocial butterfly|full of (?:friends|people|visitors)|(?:friends|mates|people) round|love (?:a (?:good )?)?part(?:y|ies)"),
               S(r"introvert|homebody|rarely (?:have|invite|bring|home)|keep to myself|private person|no (?:guests|visitors|parties)|don'?t (?:invite|have) (?:people|guests|friends)|own space|alone time|not (?:into|interested in) (?:parties|guests|hosting)|without visitors|rarely go(?:es)? out")),
    "noise": (S(r"\bloud|lively|noisy|drummer|drum kit|part(?:y|ies)|play(?:ing)? (?:music|guitar|piano|drums)|music (?:a lot|on|all)|expect some music|laughter|karaoke|\bbass\b"),
              S(r"quiet|calm|peace|silen(?:t|ce)|noise[- ]sensitive|light sleeper|concentrate|study in peace|low volume")),
}
CLEAN_HI = S(r"\btidy|spotless|organi[sz]ed|\bneat\b|immaculate|clutter|clean every|very clean|clean (?:kitchen|person|home|freak)|super clean|perfectionist|hate(?:s)? mess|clean as i go|keep (?:it|things|the place|the flat|the house|everything) (?:clean|tidy)")
CLEAN_LO = S(r"relaxed about (?:the )?(?:mess|clean|housework)|laid[- ]?back about|not fussy|\bmessy|don'?t mind (?:the )?(?:mess|clutter)|dishes can wait|clutter doesn'?t bother")
CUE = S(r"\b(must|need|needs|essential|non-negotiable|important|really want|have to)\b")
NOT_SMOKER = S(r"non-?smoker|not a smoker|don'?t smoke|do not smoke")
FLAG_RE = {
    "nosmoke": S(r"no smokers|smoke-free|non-?smokers only|can'?t live with smokers|no smoking|without smok|asthma|don'?t smoke (?:indoors|inside)"),
    "pets": S(r"(?:i have|i've got|my) (?:a |an |two |three |\d )?(?:cat|dog|pet|rabbit|puppy|kitten|parrot|hamster)s?|dog lover|cat lover|\b(?:one|two|three|\d+) (?:dogs?|cats?|rabbits?|parrots?)\b"),
    "nopets": S(r"no pets|pet-free|allergic|no animals|don'?t (?:want|like) pets"),
    "wfh": S(r"work(?:ing)? (?:from home|remotely)|works from home|\bremote(?:ly)?\b|freelanc|\bwfh\b|home office|(?:work|working|run|film|study|code|trade)\b[^.;]{0,40}\b(?:from|at) home"),
    "veg": S(r"vegetarian|vegan"),
}


def _first(sentence, patterns):
    """Earliest cue that is not negated: (start, level) or None."""
    hits = sorted((m.start(), lvl) for rx, lvl in patterns for m in rx.finditer(sentence) if not NEG.search(sentence[:m.start()]))
    return hits[0] if hits else None


def extract_rules(text):
    sents = [s for s in SPLIT.split(str(text)) if s.strip()]; traits, imp = {}, {}
    for k in TRAITS:
        patterns = [(CLEAN_HI, 5), (CLEAN_LO, 1)] if k == "clean" else [(CUES[k][0], 5), (CUES[k][1], 1)]
        lvl, cue = 3, False
        for s in sents:
            hit = _first(s, patterns)
            if hit: lvl, cue = hit[1], bool(CUE.search(s)); break
        traits[k], imp[k] = lvl, 5 if (lvl != 3 and cue) else 3
    flags = {k: int(bool(r.search(text))) for k, r in FLAG_RE.items()}
    flags["smoke"] = int(bool(re.search(r"\b(?:i smoke|smoker|vape|vaping|cigarettes?)\b|smoking is my", text, re.I)) and not NOT_SMOKER.search(text) and not flags["nosmoke"])
    return traits, imp, flags
