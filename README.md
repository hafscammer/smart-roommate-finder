# RoomieMatch: Smart Roommate Finder

A machine-learning roommate matching platform. Express API (JWT auth, WebSocket chat, MongoDB-ready), a **Python ML service** with seven models, and a responsive client.

## Recent enhancements
- Free-text profession extraction now returns structured occupation records: normalized title/family, seniority, employment type, workplace or institution, student field/year, side-role and current/seeking status. The Python ML path and Node offline fallback share `shared/profession_rules.json`; legacy `profession` and `professions` fields remain available.
- The profile wizard's “What the AI understood” panel shows occupation details alongside the existing lifestyle chips.
- Added RoomieMatch logo, SVG favicon and web manifest, plus a reduced-motion-aware splash/reveal, staggered cards, count-up dashboard metrics and video-inspired blurred/circular route transitions.
- Added an Aurora Glass visual refresh with frosted panels, soft gradients and a persistent collapsible sidebar. The sidebar state and light/dark preference are saved locally; mobile navigation remains usable.
- Roommate discovery is gender-matched. New accounts must choose a gender, and discovery returns compatible profiles.
- Added a role-aware admin workspace, administrator-only AI Lab navigation, and personal interests in Test Lab for every signed-in user.

## Run
```
# 1. AI service (first start trains bootstrap models if model artifacts are missing)
pip install -r ai-service/requirements.txt
python ai-service/app.py                 # python3 on macOS/Linux, http://127.0.0.1:8000

# Optional: fetch approved CC0 datasets and retrain the supported text models
npm run ai:train:public

# 2. Web app
npm install
npm start                                # http://localhost:3000
```
The database starts empty. Create an account through **Sign up**. Without the Python service the app still works and falls back to rule-based scoring; the sidebar shows which engine is active.

Optional services (all off by default, see `.env.example`):
- **MongoDB**: `docker compose up -d mongo`, then `MONGO_URL=mongodb://127.0.0.1:27017 npm start`.
- **E-mail**: `SMTP_URL=smtp://user:pass@host:587` (uses `nodemailer`). Without it, verification and reset links are printed in the terminal and shown in the UI in dev mode.
- **Photo storage**: `S3_BUCKET=my-bucket S3_REGION=eu-west-1` (uses `@aws-sdk/client-s3`). Default is local disk.
- **Admin accounts**: create a normal account first, add its email to `ADMIN_EMAILS`, then restart the server. Admins get `/admin.html`; users cannot self-assign admin access at sign-up. Keep `ADMIN_EMAILS` private to the operator.\n- **Automatic retraining**: set the same `AI_ADMIN_TOKEN` for both processes and `AI_RETRAIN_HOURS=24`.

## Where machine learning is used
| Feature | Model | Where you see it |
|---|---|---|
| Compatibility | Gradient boosting on 37 pair features (trait gaps, importance, budget, property, **commute distance**, description similarity, tag overlap), scored in **both directions** | Match ring, "They fit you X% / you fit them Y%" |
| Ordering | Pointwise two-way score, with a pairwise **learning-to-rank** re-ranker used only if it beats it on held-out users | Order of the Discover list |
| Explanations | Counterfactual analysis of the model (what if this factor were perfect?) | Compare lifestyle tiles |
| Description reader | TF-IDF + logistic regression, sentence level, plus keyword safety net | Wizard "What the AI understood": lifestyle, must-haves, habits, dealbreakers, professions |
| Occupations | Gazetteer of ~320 job titles plus "I am a ..." patterns for jobs not on the list, and a logistic-regression classifier that reads the words around each candidate so "my sister is a doctor" or "looking for a student" is ignored | Profession tag, "What the AI understood" |
| Taste Lab | Bayesian logistic regression (Laplace approximation) that learns one person's roommate taste from yes/no answers on made-up profiles, with active learning to choose the next profile | Taste Lab page, "Your taste X%" on cards, Discover ordering |
| Tags (1 to 2 per profile) | Multi-label model ranked by probability x informativeness, boosted for must-haves. No description: one tag from a structured-answers model if confident, otherwise no tag | Tag chips |
| Description embeddings | TF-IDF + truncated SVD (LSA), 32 dimensions | "People like them", similarity feature |
| Personas | k-means clustering of lifestyle and habits, clusters named automatically | "Roommate persona" on profiles |
| Collaborative filtering | Item-to-item SVD on saves, requests, accepts and messages; switches on once enough real events exist | "Liked by similar people" in "People like them" |
| Safety | Classifier for toxic, scam and contact-detail messages and bios | Blocked or warned messages, rejected bios |
| Price check | Quantile gradient boosting (15/50/85%) | Wizard and profile "AI price check" |
| Smart replies | Intent classifier + profile-aware answers | Reply chips in chat |
| Learning | Real accept/decline outcomes retrain the compatibility model (and feed collaborative filtering), hot-swapped with no downtime | `npm run ai:retrain`, `POST /api/admin/retrain`, scheduler |

### Evaluation (no data leakage)
Users are split 70/10/20 and every number comes from test users who appear in no training pair. `npm run ai:eval` regenerates `ai-service/reports/ML_REPORT.md` with figures: models compared (rule formula, logistic regression, random forest, tuned gradient boosting), bootstrap confidence interval, repeated user-disjoint splits, ablations, calibration, learning curve, permutation importance, fairness slices by city and role, ranking quality (NDCG@5), tag quality and a test of the description reader on freely written text.

### Public datasets, licensing and model training

RoomieMatch deliberately uses a strict **CC0-1.0 / public-domain-only** ingestion policy. A dataset being visible on Kaggle, GitHub or Hugging Face is not enough: the dataset itself must have a clear, compatible licence. The fetch script does not scrape Kaggle pages or ingest datasets with missing, unclear, share-alike or attribution conditions. No Kaggle dataset was selected because a suitable dataset with verified CC0 terms and roommate-relevant labels was not established.

Run `npm run ai:fetch-data` to retrieve the two approved sources below. Only the processed training subsets are saved under `ai-service/data/external/`; they are git-ignored and are not bundled into the application ZIP. The fetcher does not clone repositories or download a full Civil Comments archive. The exact retrieval time, record counts, transformations and source URLs are written to `ai-service/data/DATASET_PROVENANCE.json`.

| Dataset | Source and licence | Records used | Model use and limits |
|---|---|---:|---|
| Dictionary of Titles (1991 transcription) | [Harvard Dataverse DOI 10.7910/DVN/DQW8IP](https://doi.org/10.7910/DVN/DQW8IP), **CC0 1.0** | Extracted title candidates; count recorded after fetch | Expands the occupation gazetteer used by the profession reader and the title-context classifier's training vocabulary. It is a historical occupation dictionary, not labelled modern bios. The positive/negative first-person context sentences used to teach self-vs-other/current-vs-past distinctions remain project-generated synthetic examples. |
| Civil Comments | [Google Civil Comments on Hugging Face](https://huggingface.co/datasets/google/civil_comments), **CC0 1.0** | Balanced high-confidence sample; target up to 3,000 | Adds general English toxic/clean examples to the moderation classifier. Toxicity >= 0.70 is mapped to `toxic`, <= 0.05 to `ok`; ambiguous examples are excluded. This is general online-comment data, not roommate-chat-specific. Scam and off-platform-contact labels remain project-authored synthetic examples and deterministic safety rules. |

The trainer automatically uses these files when present. `npm run ai:train:public` performs fetch then training. `npm run ai:train` trains with any already-fetched public files plus the project's synthetic bootstrap data. If fetching fails (for example, no internet), no external data is claimed or silently fabricated; the normal synthetic bootstrap remains available. External dataset files are not committed.

### Which models use which data?

- **Profession extraction:** real CC0 occupation-title vocabulary + project-authored synthetic contextual examples + conservative linguistic rules. The public dictionary expands recall; it does not magically supply ground-truth labels for free-form roommate bios.
- **Message safety:** CC0 Civil Comments for general toxic/clean language, synthetic scam/contact examples, and regex checks for phone numbers/e-mail/off-platform contact. Review false positives before production use.
- **Compatibility, ranking, Taste Lab, tags, personas and collaborative filtering:** no suitable verified CC0 roommate dataset with real preferences and observed match outcomes was identified. These models therefore use generated bootstrap profiles and, increasingly, first-party accept/decline/save/message events. Using unrelated housing or social-media data as roommate compatibility labels would create misleading training targets.
- **Rent estimate:** currently a synthetic demonstration market for supported cities. No CC0 dataset with comparable room-level rent, property type, furnishing and bedroom labels for Lahore/Faisalabad/Islamabad was verified, so no foreign-city rent data is misrepresented as Pakistan data.
- **Description traits and smart replies:** project-generated examples and explicit rules until consented, appropriately labelled in-product feedback is available.

### Real feedback experiment (user-disjoint)

The app already exports accepted/declined connection outcomes. Run `npm run ai:export-interactions` and then `npm run ai:feedback-eval`. `ai-service/reports/FEEDBACK_EVAL.md` reports AUC, Brier score, accuracy, precision and recall only when there are enough genuine outcomes. It partitions users 70/30 and includes an interaction in a partition only when **both endpoints** belong to that partition; cross-partition edges are excluded. This prevents the same user from appearing in training and test interactions. It predicts one-sided request decisions, not mutual long-term roommate success. When data is too small, the report explicitly says insufficient data instead of substituting synthetic metrics.

### Honest numbers

Until sufficient first-party outcomes exist, compatibility and ranking metrics are synthetic benchmark results. They show that the code can recover patterns from its generated data; they do **not** establish accuracy on real people. Profession extraction is separately tested on authored free-text regression cases, but those are development checks, not a statistically representative external benchmark. The public occupation dictionary improves vocabulary coverage, while context classification remains dependent on the synthetic context examples and the rule layer. Taste Lab simulation measures whether a preference learner can recover simulated preferences, not whether it predicts a person's real-life roommate satisfaction. Commute coordinates in `shared/places.json` are approximate demo values.

Connection requests remain pending until the recipient accepts or declines them. A night/day toggle sits at the top right, and scrollbars are hidden while scrolling still works.

## Accounts and security
bcrypt passwords, JWT sessions (a password change invalidates old tokens), lockout after 5 failed logins, rate limits on login, sign-up, resend and reset, e-mail verification (unverified users can browse but not send requests or messages), password reset by single-use hashed tokens with expiry, no account enumeration on "forgot password", validated photo uploads, security headers.

## Live chat
A dependency-free WebSocket server (`server/services/realtime.js`) pushes messages, typing indicators, read receipts ("Seen") and request updates. Clients get a one-time ticket from `POST /api/ws/ticket`. The client falls back to polling only while the socket is down. There is deliberately no online-status dot on avatars.

## Structure
```
ai-service/                 Python ML service (Flask)
  app.py                    /health /analyze /tags /extract /moderate /rent /suggest /retrain
  pipeline/                 schema, places, features, synth, tagmodel, extract, rules, occupations, embed, personas, collab, ranker, taste, taste_sim, moderation, rent, replies, heldout, train, predict, evaluate, feedback_eval
  tools/fetch_public_datasets.py  CC0-only public data fetcher with provenance logging
  tools/export_lexicon.py   writes shared/lexicon.json so the Node fallback uses the same patterns
  tests/                    27 unit/integration tests (npm run ai:test); heldout, blind and wild description files for the free-text checks
  reports/                  ML_REPORT.md, evaluation.json and figures (npm run ai:eval)
shared/places.json          areas, campuses and workplaces used by both services
server/                     Express API
  db.js, store/mongo.js     JSON file or MongoDB persistence
  routes/                   auth, people, requests, messages, admin
  services/                 ai (ML client + fallbacks), realtime, mailer, photos, places, retrain, limiter
  tests/smoke.js            15 route tests with lightweight stand-ins (npm test)
client/                     index.html, css/styles.css, js/ (main, components, api, ws, crop)
```

## Tests
`npm run ai:test` runs all 27 Python unit/integration tests (install `ai-service/requirements.txt` first). `npm test` runs the server smoke test; start the Python service first to exercise the ML paths, or leave it off to test the fallbacks. The smoke test uses stand-ins for express, bcrypt, jsonwebtoken, MongoDB and S3, so it does not prove those libraries behave identically; it does cover the application logic, the WebSocket server and the MongoDB write-behind adapter.

## Known limits
- The MongoDB adapter keeps the working set in memory and writes changes back (single server instance). Fine for a course project; move to per-query access for scale.
- The first admin workspace is intentionally read-only for user and report records; account suspension, report resolution, and destructive moderation actions are not included yet.
- The browser UI was not run in an automated browser test here.
- Real SMTP, a live MongoDB server and live S3 were not available while building, so those paths are covered only by stand-ins.

## Troubleshooting public dataset fetching

If `python tools/fetch_public_datasets.py` previously stopped with `Only 387 title candidates parsed`, that was caused by an overly strict hard-coded 500-title cutoff, not by a failed download. The Dictionary of Titles is a blank-line-delimited transcription rather than a tidy one-row-per-title table. The fetcher now parses occupational record headings, normalizes and deduplicates them, and rejects only near-empty parses (fewer than 100 titles). It prints the number of parsed candidates so the result is visible.

If the fetcher previously stopped during Civil Comments with `too few high-confidence examples (ok=..., toxic=...)`, the old implementation was scanning only the first 30,000 rows of the 1.8M-row training split. Those rows are ordered and heavily skewed toward low-toxicity examples, so the scan missed most toxic examples. The current fetcher uses the Hugging Face Dataset Viewer `/filter` API to query `toxicity <= 0.05` and `toxicity >= 0.70` directly, paginates the matching rows, and then writes a balanced sample. It intentionally fails with an actionable network/API error rather than silently training on a benign-only prefix. It does not download the full parquet archive.

If Civil Comments fails with `TimeoutError: The read operation timed out`, the filtered query exceeded the previous short HTTP timeout or Hugging Face was temporarily slow. The fetcher now allows 180 seconds per request and retries transient timeouts, disconnects, HTTP 408/429 and 5xx responses with bounded backoff. It does not lower toxicity thresholds or substitute synthetic examples. On a slow connection, PowerShell can increase the limits before rerunning:

```powershell
$env:SRF_HTTP_TIMEOUT = "300"
$env:SRF_HTTP_RETRIES = "5"
python tools/fetch_public_datasets.py
```

The occupation-title download is already saved when this second stage fails; the script may re-fetch that small source on the next run. A timeout after all retries means the Hugging Face filter service is still unavailable or too slow, not that the occupation source failed.

Run from the repository root:

```bash
npm run ai:fetch-data
npm run ai:train
```

Or from inside `ai-service`:

```bash
python tools/fetch_public_datasets.py
python -m pipeline.train
```

The fetcher needs an internet connection to reach Harvard Dataverse and Hugging Face. If the first source succeeds but the second source fails, the provenance manifest is written only after both fetches finish; fix the network/API issue and rerun the fetcher. Downloaded processed subsets are kept under `ai-service/data/external/` and are not committed to the project.

## Troubleshooting
- Sidebar says "Rule-based fallback": the Python service is not running on port 8000 (`AI_URL` / `AI_PORT`).
- "The RoomieMatch server did not answer": run `npm install`, `npm start`, open http://localhost:3000.
- Port 3000 in use: `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).
- Reset local development data: stop the server and delete `server/data/db.json`. This removes all locally stored account and activity data.

## Spiral model
1 prototype, 2 backend and auth, 3 profile builder and chat, 4 Python ML pipeline, 5 production hardening (verification and reset, MongoDB, WebSockets, S3), 6 ML everywhere (two-way scores, commute, safety, price, smart replies, retraining loop), 7 public-data provenance and user-disjoint real-feedback evaluation. Next: collect enough opt-in real outcomes, add an admin review console and independently validate fairness and safety before deployment.


### AI Lab metrics and currency
The AI Lab reads `client/data/ai-evaluation.json` and presents the offline benchmark with an explicit synthetic-data caveat. It also queries `/api/ai/status` for the current inference engine and real-interaction count. Profile country controls currency display; supported countries include PKR, GBP, CAD, USD, INR, AED, AUD, NZD, EUR, SAR, BDT, NGN, ZAR, TRY and SGD. The rent model training baselines are expressed in the corresponding local units for the demo cities (Faisalabad/Lahore/Islamabad in PKR, London in GBP, Toronto in CAD).


## Messaging improvements

- Senders can edit their own messages; edits are moderated again and marked as edited.
- Senders can delete their own messages for both participants. Deleted messages remain as a tombstone so the conversation timeline stays coherent.
- Edit/delete actions are only shown on the sender's own non-deleted messages.
- Message updates and deletions are broadcast over the existing WebSocket connection.
- The sidebar control is an icon-only panel toggle with an accessible label and saved collapsed state.
- The conversation view uses responsive glass surfaces, refined bubbles, clearer timestamps, and touch-visible message actions.

Message edit and delete requests require a verified account and an accepted connection.

## Licensing and commercial distribution

RoomieMatch is currently distributed under the Apache License 2.0. Read the root [LICENSE](LICENSE) and [LICENSING.md](LICENSING.md) before copying, modifying, or redistributing the project. The licensing notes explain the existing Apache-2.0 permissions and obligations; they do not replace the license.

Historical project changes are summarized in [CHANGELOG.md](CHANGELOG.md). Review third-party dependency and asset licenses separately before preparing a commercial release.
