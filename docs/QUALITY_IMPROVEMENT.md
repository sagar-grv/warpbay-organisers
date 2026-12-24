# Accuracy and coverage improvement

## Measured baseline (offline replay)

The 1,310-site saved evidence set was replayed in rules-only mode. No new crawling, external AI, or paid API calls were used. These are historical reference labels, not independently adjudicated ground truth.

| Metric | Result |
|---|---:|
| Sites / labelled sites | 1,310 / 1,094 |
| Reference-positive sites | 336 |
| Confirmed organisers | 203 (157 reference-positive, 30 reference-negative, 16 unlabelled) |
| Needs review / non-organiser / failed | 830 / 66 / 211 |
| Precision on labelled confirmed organisers | 83.96% (157/187) |
| Recall against labelled positives | 46.73% (157/336) |
| Reference-positive crawl failures | 27 |
| Reference-positive misses with successful crawl | 152 |
| Emails / phones with a literal source witness | 569/569 / 494/494 |
| Targeted regression tests | 50/50 passed |

Literal contact evidence establishes provenance, not email deliverability, current employment, or the right decision-maker. Historical labels include contradictory examples; disagreements require human review, not automatic label changes. Do not interpret the measured precision as a production guarantee.

## Keep event discovery separate from ownership

The eight business-requested phrases are useful discovery triggers. They can qualify a lead for the Verified workspace with an explicit keyword-only badge, without confirming that the company owns the event. A directory, venue, sponsor, supplier, or participant can legitimately use those phrases. Keep the role decision, event discovery, keyword match, sales readiness, and contact provenance independently inspectable. Do not invent missing contact or event fields.

## Prioritised next steps

1. **Adjudicate the highest-impact disagreements.** Review the 30 labelled false positives and 152 non-failed false negatives using saved evidence and source excerpts. Distinguish actual wrong decisions, stale or incorrect historical labels, insufficient evidence, and genuine third-party events. Separate technical failure from negative classification.
2. **Reevaluate existing evidence locally** before making another request: rerun rules or an optional local advisory model on retained own-site excerpts, preserving the source URL and ownership witness. An ambiguous or unsupported result stays in review. A previous offline strict-witness ML experiment improved reference precision to 84.39% and recall to 51.49%; this remains advisory until independently validated.
3. **Bound the recovery workload.** Retry only recoverable failures after backoff, prioritizing the 27 known-positive benchmark failures for evaluation. In production, use operational retry reasons, not historical reference labels. Respect site access controls, crawl caps and resource budgets; defer work when limits are reached rather than attempting an unlimited crawl.
4. **Measure before rollout.** Keep a fixed, untouched domain-based holdout, deduplicate by domain, adjudicate a blind sample, and compare precision/recall, technical failure rate, named event coverage, contact source coverage, requests per domain, processing time and resource consumption. Report denominators and unknowns. Reject a change that reduces validated ownership precision or weakens source/role safeguards.
5. **Improve review workflow.** Show the supporting excerpt, official source, role conflict, missing fields, event timing and advisory confidence together; allow an authorized reviewer to approve or downgrade with an audit record. Do not replace evidence with a score.

A quality improvement is accepted only when it passes regression tests and the held-out provenance/accuracy checks. No guaranteed accuracy target is claimed from these provisional labels. Keep private benchmark rows and local model weights out of the public repository.
