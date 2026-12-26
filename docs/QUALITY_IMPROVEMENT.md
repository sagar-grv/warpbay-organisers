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

## Scoped ownership correction (v9)

The deployed rules at `b6af3070` previously treated some supporting service descriptions, customer roles, similar-but-different organiser names, editorial registration controls, and customer testimonials as first-party organiser proof. The current rules:
- distinguish exhibition logistics/stalls/software and customer-role claims from producing an event;
- require a complete, source-backed named organiser identity, including legitimate legal suffixes;
- do not auto-confirm ownership from dates and participation CTAs on editorial/client case-study pages;
- do not let inferred event-edition controls override explicit provider evidence. Direct first-party ownership can still establish a genuine organiser that also provides services;
- retain all eight keyword signals and complete visible text for event discovery. Explicitly marked testimonial/customer-quote spans are excluded only from ownership matching; compact offsets avoid duplicating page evidence;
- keep technical DNS failures separate from negative role decisions. A pinned DNS-over-HTTPS lookup now completes asynchronously so unavailable network sockets do not crash the worker.

### Validation and limits

The workbook and Clean Data CSV were accessible privately, but the complete historical 1,310-domain raw page evidence was not. Its short historical snippets (up to 240 characters) lack a complete source trail and cannot certify current ownership. Before obtaining classifier outputs, a deterministic deduplicated 24-domain spot sample was fixed, balanced 6 provisional positives and 6 negatives in each of development and holdout. HTTP-only depth-2 crawling (two simultaneous domains, existing guardrails, no paid resources) was stopped at the predeclared feasibility gate: the first four development sites returned DNS/network access failures and zero readable first-party pages in this environment. Twenty domains were not attempted, including the entire holdout. The initial environment-triggered unhandled socket failure was corrected before the gate completed. No robots, SSRF or access rules were bypassed; no production reads/writes, scans, or AI calls were used. **New real-domain precision and recall cannot be estimated from this run.**

The fixed synthetic ownership regression suite (`tests/fixtures/ownership-scope-cases.mjs`) is deliberately constructed around known attribution failures, not representative real-world ground truth:

| Decision cases | Deployed base | Scoped rules |
|---|---:|---:|
| Supported organiser examples confirmed (5) | 5 | 5 |
| Explicit provider example correctly negative (1) | 1 | 1 |
| Keyword-only example correctly retained for review (1) | 1 | 1 |
| Six unsupported ownership promotions correctly retained for review (6) | 0 | 6 |

These are narrowly justified correctness guardrails. They do not prove higher real-world precision/recall or a new percentage accuracy. Keep historical measurements explicitly provisional; replay and manually adjudicate saved full evidence or an authorised held-out live sample when accessible before broader recall/model changes.

### Existing results

No saved result is silently edited or automatically rescanned. Recent reuse accepts conflict-free human decisions or automated results with current rules and complete scoped evidence at the requested depth. Older automated results remain visible, and a freshly submitted site can require a new attempt under the unchanged scan ceilings. An authorized reviewer can use **Re-evaluate stored pages** to apply current text rules without new website requests; older stored text cannot recover omitted HTML testimony/section context, so the evidence UI explains that a fresh scan may be necessary for those checks. Manual reviews and sales stage history are preserved.
