import json, os, tempfile, unittest
from unittest.mock import patch
from pipeline.train import load_public_moderation
from pipeline.feedback_eval import evaluate
from tools import fetch_public_datasets
from tools.fetch_public_datasets import parse_occupation_titles


class PublicDataTests(unittest.TestCase):
    def test_dictionary_parser_reads_blank_line_records_and_deduplicates(self):
        source = """ACCOUNTANT, COST\n012.167-010\nPlans and controls costs for a business.\n\n\nREGISTERED NURSE (R.N.)\n075.364-010\nProvides nursing care to patients.\n\nDATA ENTRY CLERK\n203.582-054\nEnters information into records.\n"""
        titles = parse_occupation_titles(source)
        self.assertIn("Accountant, Cost", titles)
        self.assertIn("Registered Nurse", titles)
        self.assertIn("Data Entry Clerk", titles)
        self.assertEqual(len(titles), 3)

    def test_dictionary_parser_ignores_codes_and_prose(self):
        source = """123.456-010\nThis is a long description of the duties.\n\nUNITED STATES DEPARTMENT OF LABOR\n\nOCCUPATIONAL DEFINITIONS\n"""
        self.assertEqual(parse_occupation_titles(source), [])

    def test_get_json_retries_transient_timeout_then_succeeds(self):
        class FakeResponse:
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self): return b'{"ok": true}'
        with patch.object(fetch_public_datasets.urllib.request, "urlopen", side_effect=[TimeoutError("read timed out"), FakeResponse()]) as mocked, \
             patch.object(fetch_public_datasets.time, "sleep"):
            result = fetch_public_datasets.get_json("https://example.test/data", timeout=1, retries=1)
        self.assertEqual(result, {"ok": True})
        self.assertEqual(mocked.call_count, 2)
        self.assertEqual(mocked.call_args_list[0].kwargs["timeout"], 1)

    def test_civil_comments_uses_filtered_queries_not_sequential_prefix(self):
        with tempfile.TemporaryDirectory() as d:
            ok_rows = [{"row": {"text": f"A clean comment with enough words number {i}.", "toxicity": 0.0}} for i in range(250)]
            toxic_rows = [{"row": {"text": f"A toxic comment with enough words number {i}.", "toxicity": 0.9}} for i in range(250)]
            def fake_get_json(url):
                if 'where=%22toxicity%22%3C%3D0.05' in url:
                    return {"rows": ok_rows, "num_rows_total": 100000}
                if 'where=%22toxicity%22%3E%3D0.70' in url:
                    return {"rows": toxic_rows, "num_rows_total": 50000}
                self.fail(f"Unexpected API request: {url}")
            with patch.object(fetch_public_datasets, "OUT", d), patch.object(fetch_public_datasets, "get_json", side_effect=fake_get_json):
                manifest = fetch_public_datasets.fetch_civil_comments(target=500)
            self.assertEqual(manifest["records"], 500)
            self.assertEqual(manifest["matching_rows_available"], {"ok": 100000, "toxic": 50000})
            with open(os.path.join(d, "civil_comments_cc0.jsonl"), encoding="utf-8") as f:
                rows = [json.loads(line) for line in f]
            self.assertEqual(sum(r["label"] == "ok" for r in rows), 250)
            self.assertEqual(sum(r["label"] == "toxic" for r in rows), 250)

    def test_load_public_moderation_filters_and_caps(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "sample.jsonl")
            with open(p, "w", encoding="utf-8") as f:
                f.write(json.dumps({"text": "This is a clean public comment with enough text.", "label": "ok"}) + "\n")
                f.write(json.dumps({"text": "This is a clearly toxic comment with enough text.", "label": "toxic"}) + "\n")
                f.write(json.dumps({"text": "short", "label": "ok"}) + "\n")
                f.write(json.dumps({"text": "uncertain comment with enough text", "label": "maybe"}) + "\n")
            x, y, n = load_public_moderation(p)
            self.assertEqual(n, 2); self.assertEqual(len(x), 2); self.assertEqual(set(y), {"ok", "toxic"})

    def test_feedback_eval_reports_insufficient_without_synthetic_substitution(self):
        with tempfile.TemporaryDirectory() as d:
            src = os.path.join(d, "interactions.json"); out = os.path.join(d, "report")
            with open(src, "w", encoding="utf-8") as f: json.dump([], f)
            result = evaluate(src, out_dir=out)
            self.assertEqual(result["status"], "insufficient_data")
            self.assertTrue(os.path.isfile(os.path.join(out, "FEEDBACK_EVAL.md")))
            self.assertNotIn("auc", result)


if __name__ == "__main__": unittest.main()
