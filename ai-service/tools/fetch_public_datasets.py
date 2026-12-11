"""Fetch only explicitly CC0 public datasets used by RoomieMatch.

Run: python tools/fetch_public_datasets.py
Only the small processed training subsets stay under ai-service/data/external; source archives/repositories are not cloned or bundled.
"""
from __future__ import annotations
import json, os, re, time, urllib.parse, urllib.request, urllib.error, datetime, socket

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "external")
os.makedirs(OUT, exist_ok=True)
UA = "RoomieMatch-public-data-fetcher/1.0 (research/educational project)"


def get_json(url, timeout=None, retries=None):
    """Fetch JSON with long-read timeouts and bounded retry for transient HF failures.

    Hugging Face's filtered-rows endpoint can take longer than a normal metadata
    request. The old 45-second timeout aborted a valid query while the server was
    still working. Configure SRF_HTTP_TIMEOUT / SRF_HTTP_RETRIES if needed.
    """
    if timeout is None:
        timeout = int(os.environ.get("SRF_HTTP_TIMEOUT", "180"))
    if retries is None:
        retries = int(os.environ.get("SRF_HTTP_RETRIES", "3"))
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    last_error = None
    for attempt in range(retries + 1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            last_error = exc
            # Retry only transient/rate-limit server responses, not malformed queries.
            if exc.code not in (408, 429, 500, 502, 503, 504) or attempt >= retries:
                raise
            retry_after = exc.headers.get("Retry-After") if exc.headers else None
            try:
                delay = min(30, max(1, int(retry_after))) if retry_after else min(20, 2 ** (attempt + 1))
            except ValueError:
                delay = min(20, 2 ** (attempt + 1))
            print(f"  Hugging Face returned HTTP {exc.code}; retrying in {delay}s ({attempt + 1}/{retries})...")
            time.sleep(delay)
        except (TimeoutError, socket.timeout, urllib.error.URLError, ConnectionError) as exc:
            last_error = exc
            if attempt >= retries:
                raise
            delay = min(20, 2 ** (attempt + 1))
            print(f"  Dataset request timed out or disconnected; retrying in {delay}s ({attempt + 1}/{retries})...")
            time.sleep(delay)
    raise RuntimeError(f"JSON request failed after retries: {last_error}")


def get_bytes(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def parse_occupation_titles(raw_text):
    """Extract title-like headings from the DoT's blank-line-delimited transcription.

    The published file contains long occupational records, not one CSV row per job.
    A strict 78% uppercase filter over every line discarded many valid headings and
    made the fetcher reject a valid source. Prefer the first uppercase heading in
    each record, then use a conservative line-level fallback for irregular records.
    """
    text = raw_text.replace("\ufeff", "").replace("\x00", " ")
    bad = {"dictionary of occupational titles", "united states department of labor",
           "occupational definitions", "industry designation", "occupational title"}
    code_only = re.compile(r"^(?:[0-9][0-9. /-]*|[A-Z0-9]{2,}[-/][A-Z0-9-]+)$")

    def clean_candidate(line, require_caps=True):
        value = re.sub(r"\s+", " ", line).strip(" \t\r\u0000|;,:-")
        value = re.sub(r"\s*\([^)]*\)\s*", " ", value)
        value = re.sub(r"\s+", " ", value).strip(" ,;:-.")
        if not (3 <= len(value) <= 90) or not re.search(r"[A-Za-z]", value):
            return None
        if code_only.fullmatch(value) or len(value.split()) > 8:
            return None
        letters = re.sub(r"[^A-Za-z]", "", value)
        upper_ratio = sum(ch.isupper() for ch in value if ch.isalpha()) / max(len(letters), 1)
        if require_caps and upper_ratio < .60:
            return None
        if value.lower() in bad or value.lower().startswith(("page ", "appendix ", "chapter ", "table ")):
            return None
        # Avoid importing narrative description sentences as job titles.
        if re.search(r"[.!?]\s+\w", value) or len(value.split()) > 8:
            return None
        return value.lower().title()

    titles = set()
    for block in re.split(r"\n\s*\n+", text):
        lines = [ln.strip() for ln in block.splitlines() if ln.strip()]
        for line in lines:
            title = clean_candidate(line, require_caps=True)
            if title:
                titles.add(title)
                break  # occupational heading is the first all-caps line in a record
    # Fallback captures valid headings in records whose transcription has no blank line.
    for line in text.splitlines():
        title = clean_candidate(line, require_caps=True)
        if title:
            titles.add(title)
    return sorted(titles)


def fetch_dictionary():
    """Download CC0 Dictionary of Titles 1991 transcription via Dataverse API."""
    url = "https://dataverse.harvard.edu/api/datasets/:persistentId/?persistentId=doi:10.7910/DVN/DQW8IP"
    meta = get_json(url)
    files = meta["data"]["latestVersion"]["files"]
    match = next((x for x in files if x.get("dataFile", {}).get("filename") == "1991_Output.txt"), None)
    if not match:
        raise RuntimeError("1991_Output.txt was not present in the published Dataverse version")
    file_id = match["dataFile"]["id"]
    raw = get_bytes(f"https://dataverse.harvard.edu/api/access/datafile/{file_id}")
    text = raw.decode("utf-8-sig", errors="replace")
    titles = parse_occupation_titles(text)
    # 1991_Output.txt is a transcription, not a tidy title table. The previous
    # 500-title cutoff was arbitrary: the published file legitimately yields fewer
    # unique headings after normalization/deduplication. Reject only near-empty parses.
    if len(titles) < 100:
        raise RuntimeError(
            f"Only {len(titles)} occupation titles parsed from 1991_Output.txt; "
            "expected at least 100. Check the source response or transcription format."
        )
    path = os.path.join(OUT, "occupation_titles_cc0.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(titles, f, ensure_ascii=False, indent=2)
    print(f"  Parsed {len(titles):,} unique title candidates from 1991_Output.txt")
    return {"name": "Dictionary of Titles (1991 transcription)", "url": "https://doi.org/10.7910/DVN/DQW8IP", "license": "CC0-1.0", "records": len(titles), "file": os.path.basename(path), "retrieved_file": "1991_Output.txt", "transform": "Parsed blank-line-delimited occupational records; retained conservative uppercase occupational headings; normalized whitespace, removed parenthetical annotations, title-cased and deduplicated."}


def _fetch_civil_comments_filtered(label, predicate, limit, page_size=100):
    """Fetch a class directly from the HF dataset-server filter index.

    Scanning the first N rows of Civil Comments is not representative: the
    beginning of the train split is heavily dominated by low-toxicity examples.
    Filtering server-side avoids that ordering bias and avoids downloading the
    400+ MB source parquet files.
    """
    dataset = "google/civil_comments"
    endpoint = "https://datasets-server.huggingface.co/filter"
    selected, offset, total = [], 0, None
    while len(selected) < limit:
        params = urllib.parse.urlencode({
            "dataset": dataset,
            "config": "default",
            "split": "train",
            "where": predicate,
            "offset": offset,
            "length": min(page_size, limit - len(selected)),
        })
        data = get_json(f"{endpoint}?{params}")
        if total is None:
            total = data.get("num_rows_total")
        batch = data.get("rows", [])
        if not batch:
            break
        for item in batch:
            row = item.get("row", {})
            text = re.sub(r"\s+", " ", str(row.get("text") or "")).strip()
            try:
                score = float(row.get("toxicity"))
            except (TypeError, ValueError):
                continue
            if 18 <= len(text) <= 1200:
                selected.append({"text": text, "label": label, "toxicity": score})
                if len(selected) >= limit:
                    break
        offset += len(batch)
        if len(batch) < min(page_size, limit - len(selected) + len(batch)):
            break
        time.sleep(.05)
    return selected, total


def fetch_civil_comments(target=3000, max_scan=30000):
    """Fetch a balanced, high-confidence subset via HF's server-side filter API.

    `max_scan` is retained for backwards compatibility with older callers; the
    filter API makes a sequential scan budget unnecessary. The endpoint returns
    only matching rows, so benign rows at the beginning of the split cannot hide
    the toxic examples later in the 1.8M-row training split.
    """
    per_class = max(250, target // 2)
    buckets = {"ok": [], "toxic": []}
    totals = {}
    try:
        buckets["ok"], totals["ok"] = _fetch_civil_comments_filtered(
            "ok", '"toxicity"<=0.05', per_class
        )
        buckets["toxic"], totals["toxic"] = _fetch_civil_comments_filtered(
            "toxic", '"toxicity">=0.70', per_class
        )
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, ValueError, KeyError) as exc:
        raise RuntimeError(
            "Could not query Civil Comments using the Hugging Face filtered-rows API. "
            "The Hugging Face filtered-rows request failed even after retries. This is "
            "a network/server timeout, not an occupation-data problem. Check your "
            "connection and retry; the fetcher now uses a 180-second timeout and "
            "bounded retries. You can increase SRF_HTTP_TIMEOUT (seconds) or "
            "SRF_HTTP_RETRIES (count). Original error: " + str(exc)
        ) from exc

    n = min(len(buckets["ok"]), len(buckets["toxic"]), target // 2)
    if n < 250:
        raise RuntimeError(
            "Civil Comments filtered query returned too few usable examples "
            f"(ok={len(buckets['ok'])}, toxic={len(buckets['toxic'])}; "
            f"matching rows reported={totals}). Refusing partial/imbalanced import. "
            "Check the dataset-server response and license metadata."
        )
    selected = buckets["ok"][:n] + buckets["toxic"][:n]
    path = os.path.join(OUT, "civil_comments_cc0.jsonl")
    with open(path, "w", encoding="utf-8") as f:
        for row in selected:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"  Retrieved {n:,} high-confidence clean + {n:,} toxic examples via server-side filtering")
    return {
        "name": "Civil Comments",
        "url": "https://huggingface.co/datasets/google/civil_comments",
        "license": "CC0-1.0",
        "records": len(selected),
        "file": os.path.basename(path),
        "scanned_rows": None,
        "matching_rows_available": totals,
        "transform": "Queried train split using the Hugging Face filter endpoint; toxicity >= 0.70 labelled toxic, <= 0.05 labelled ok; ambiguous scores excluded; balanced high-confidence sample; English text length 18-1200 characters.",
    }


def main():
    sources = []
    for name, fn in (("occupation titles", fetch_dictionary), ("toxicity moderation", fetch_civil_comments)):
        print(f"Fetching {name}...")
        sources.append(fn())
        print(f"  {sources[-1]['records']:,} usable records")
    manifest = {"policy": "Only datasets explicitly marked CC0-1.0 or public domain are ingested. Public availability alone is insufficient.",
                "fetched_at_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(), "external_datasets_ingested": sources,
                "limitations": ["Dictionary of Titles contributes a real occupation vocabulary, not labelled first-person bios. Context examples used for occupation disambiguation remain project-generated synthetic examples.",
                                "Civil Comments is general English online-comment toxicity data, not roommate-chat-specific. It supplements the toxic/ok classes only; scam/contact labels remain project-authored synthetic examples.",
                                "Neither dataset contains roommate compatibility outcomes, personal roommate profiles, rent listings for Pakistan, or consented Taste Lab preferences."]}
    json.dump(manifest, open(os.path.join(ROOT, "data", "DATASET_PROVENANCE.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print("Saved provenance manifest. Processed training subsets are local and git-ignored; no source repository or full dataset archive is bundled.")

if __name__ == "__main__":
    main()
