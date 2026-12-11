# Public-data training run

Completed: 2026-12-06T20:40:12.214640+00:00

## Strict data policy
Only external datasets with an explicit CC0-1.0, PDDL-1.0, or unambiguous public-domain dedication may be ingested. CC-BY, MIT, unknown, non-commercial, and unclear terms are excluded.

## What was actually trained
- Synthetic profiles: 1,500
- Synthetic labelled roommate pairs: 60,000
- Real user interactions: 0
- Random seed: 17

No external dataset was ingested in this run. The pipeline used project-generated synthetic examples. A CC0 Dictionary of Titles dataset was identified as a possible occupation-vocabulary source, but its files were not retrieved and therefore were not used. Census occupation lists are another candidate pending exact-release verification.

## Benchmark metrics (synthetic only)
- Compatibility ROC-AUC on user-disjoint test users: 0.9464
- Rule-baseline ROC-AUC: 0.8861
- Compatibility accuracy: 0.8766
- Mutual ranking NDCG@5: 0.9883
- Unseen-title occupation accuracy: 0.9949

These are synthetic benchmark metrics, not real-world roommate compatibility performance. No real roommate success/failure outcomes were used. See `data/DATASET_PROVENANCE.json` for the audit.
