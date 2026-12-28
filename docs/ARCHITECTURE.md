# WarpBay — product and system architecture

## Product purpose

WarpBay is a B2B event-organiser intelligence and sales research system, not a scraper or a general event directory. Its primary user is the WarpBay sales/research team. It turns submitted website lists into distinct, evidence-backed prospects who may benefit from WarpBay's event-management offering. It should answer:

1. Is the website owner an event organiser, a vendor, an event listing site, or still unknown?
2. Which real conferences, summits, awards, exhibitions, expos and trade shows can be found, and which are proven to belong to the organiser?
3. What publicly published business contact, company/location and event information can be sourced?
4. Is this a fresh, actionable lead or one already researched/contacted?
5. Can a researcher inspect sources, correct uncertain decisions and export a clean list without redoing past work?

No automatic outreach or guessed identity. India/state/location are searchable attributes, not assumed values. The eight developer-requested event phrases qualify a lead for the Verified Leads workspace but do not prove ownership. Event presence, organiser ownership, sales readiness, and an outreach stage are four different concepts.

## Architecture in the current preview

```mermaid
flowchart TD
  A[CSV / Excel / pasted sites] --> B[Normalize and deduplicate within job]
  B --> C[(Durable jobs and leased tasks)]
  C --> D[Independent screening worker]
  D --> E[Safe HTTP crawl / sitemap / Crawlee recovery / JS fallback]
  E --> F[Source-backed evidence and structured fields]
  F --> G[Rule-based ownership + event validation]
  F --> H[Eight keyword signals]
  F --> I[Optional offline ML / manual AI review]
  G --> J[(Task observations and immutable history)]
  H --> J
  I --> J
  J --> K[Per-job results, events, failures and review]
  J --> L[Cross-job lead directory by hostname]
  L --> M[Conflict, freshness and contact readiness gate]
  K --> N[Human review and rescan]
  N --> J
  M --> O[Sales research stage / filtered CSV and Excel]
  O --> J
```

| Layer | Implementation | Responsibility |
|---|---|---|
| UI and access | Next.js, app/Jobs.js, app/LeadDirectory.js, proxy.js | Authenticated import, job monitoring, evidence review, sales directory, export. |
| API | app/api/jobs/route.js, app/api/catalog/route.js | Validate requests, page job data, project directory, preserve review/stage updates, safe CSV/Excel. |
| Data and orchestration | screen_jobs, screen_tasks, screen_pages, screen_history; screen-queue.js, screen-postgres.js, screen-storage.js | Durable per-job input, atomic leases, bounded retries, resumability, page evidence, observation history, role-limited storage. |
| Acquisition | screen-crawl.js, crawl.js, crawlee-fallback.js | Bounded-depth crawling, public-address and robots checks, source preservation, canonical aliases, JS fallback. |
| Extraction and ownership | evidence.js, jobscan.js, organiser-evidence.js, decide.js, organiser-recall.js, keyword-qualification.js | Record explicit facts and ownership witnesses. External events can be discovered without promoting ownership. |
| Optional AI | screen-ai.js, organiser-ai-evidence.js, ml-review.js | Prioritise difficult cases using private model or manually requested AI; do not auto-promote unsupported results. |
| Lead intelligence | lead-catalog.js | Compact project-wide observations, one row per host, latest successful result, explicit human review precedence, conflict detection, fresh contact gate, cross-job stage history. |
| Delivery | Dockerfile.worker, GitHub scan workflow, Vercel preview | Web/API separated from async crawling; worker can run locally or as hosted job. |

## Data semantics and decision rules

- **Observation identity:** an individual submitted website within one job; the source result and evidence are never merged destructively. Same domain across multiple jobs yields one directory entry; strip www, scheme and path, preserve different subdomains. Failed/queued or archived jobs do not enter the directory. Failed rescans do not erase a successful observation. Different domains can still represent one company: this is not legal-entity deduplication.
- **Decision selection:** newest successful job observation by job creation date unless an explicit human-reviewed decision exists; use latest human review timestamp. Earlier conflicting automated observations are resolved by later human review; conflicting newer explicit verdicts are flagged for human reconciliation. A newer unresolved automatic scan supersedes an older automatic confirmation. Do not blend contacts from contradictory observations.
- **Human review:** a stored-page re-evaluation refreshes machine-derived facts but does not overwrite a human ownership decision or sales stage. Human edits use compare-and-set to avoid overwriting a concurrent result. Human and stage timestamps are recorded separately for new changes. Legacy records without timestamps fall back to observation update time.
- **Keyword leads:** eight case/whitespace-insensitive event phrases with same-site URL/excerpt. Display alongside confirmed organisers in the job's Verified Leads tab; in directory, explicitly separated from ownership-confirmed companies. Alternate historic observations can be inspected.
- **Upcoming events:** re-evaluate full, source-backed dates against today at directory-read time. Include an ISO timestamp or full named-month date; never assert a year-only date is upcoming. Ownership remains separate, and past events remain in job history.
- **Sales-readiness:** ownership confirmed, no unresolved conflicting explicit verdicts, a published business email or phone with source URL, source job within 90 days, pre-outreach stage. This is research readiness, not delivery validation, consent, buying intent, or a contact guarantee. Existing Contacted/Replied/Closed stages direct follow-up or no duplicate outreach. Stage comes from most recent explicit stage update across successful observations; new crawls cannot automatically reset it.
- **Evidence:** each directory entry links to its source job and exact result drawer. Recent alternate observations retain their source job links. CSV and Excel use the same current filters, source identifiers and safe spreadsheet cell encoding.

## Deployment and quality

Current design is a modular monolith with a separate worker, not unnecessary microservices. Next.js handles interactive/API requests; Postgres stores results; job workers perform network-bound crawling. The preview PostgreSQL connection is restricted to screening tables; no schema migration is needed for the directory. The current directory retrieves a compact projection and groups at most 50,000 successful observations on the server; the UI receives a page of 25. It fails explicitly above that bound. SQLite and REST fallbacks read completed job records. Large exports and larger datasets require a materialized or transactional company index plus database-side filters/paging; do not claim 100k scale tested.

The 1,310-site historical benchmark (provisional labels) reached 83.96% reference precision and 46.73% recall with rules, and 84.39% / 51.49% with strict model-assisted candidate selection. This does not establish accuracy on independently adjudicated data. Review a stratified contradiction sample, freeze an independently labelled holdout, measure precision/recall by domain type, event extraction and contact provenance, then promote model changes only after a quality gate. Track acquisition failures separately.

### Next production gates

1. Configure a restricted Actions dispatch credential or provision the existing Cloud Run worker design, then test a scan with the local laptop offline. Credentials and any paid hosting require owner control.
2. Independently label benchmark disagreements; report classification, event and contact field metrics with confidence intervals, coverage and cost/latency.
3. For larger workloads persist company identity, ownership observations, outreach stage and review ledger as normalized records; add indexed queries, idempotent ingestion and reprocessing, RBAC per team and audited exports as needed. Load-test 10k–100k observations, worker recovery, rate limiting, retention and backup/restore on staging.
4. Verify external tester access and acceptance before production promotion. Main and production data remain unchanged by preview development.

The original legacy research dashboard, Google Sheets/legacy routes and schemas remain in the repository for compatibility. The product uses the focused screening and lead-directory workspace; this document supersedes the previous plan's legacy module architecture.

## Production cutover configuration

Production uses the existing allow-list and legacy Supabase credentials and the same verified screening database through the restricted screening-only role. No legacy records are deleted or migrated. The main-branch GitHub screening workflow drains all ready tasks and runs an hourly recovery pass. It has a main-only environment and restricted database/optional NVIDIA secrets; public workflow logs omit submitted URLs. The existing legacy scanner has its own workflow and prior schedule to preserve legacy operation. The private ML weights remain local; hosted deterministic rules and optional manual AI review do not automatically promote unsupported ownership claims.

## Free-resource release (current)

- The verified hosting plans are Supabase Free (500 MB database and 5 GB uncached egress/month) and Vercel Hobby; the standard Linux runner in this public GitHub repository is free. Vercel Hobby is for personal/non-commercial use; company/commercial rollout requires a compliant hosting/account arrangement. No plan or payment changes were made.
- The quota is 2,000 site **attempts** per UTC day, 20,000 per UTC month (retries and hidden jobs count; raised 2026-12-29 for 1,000-site batches), up to 10,000 pending websites, 350 MB whole-database size, 3,000 product API reservations/day, 60,000/month and 1.5 GB/month conservatively reserved response bytes. Admins may pause new claims; attempt limits above the legacy DB caps (200/2,500) are enforced by the worker claim path until `supabase/migrations/20261229_scale_ceilings.sql` is applied by a privileged role, after which the DB policy stores the raised values directly. Jobs remain queued and can resume after reset. Throughput: worker concurrency 10, 60-minute runs, hourly schedule plus on-demand dispatch; at a conservative 45s average per site that is ~800 sites/run, so a 1,000-site batch finishes in about 1–2 runs the same day within the daily ceiling.
- The reserved response-byte counter is a protective estimate, not a provider's exact bandwidth measurement. Shared account usage, unauthenticated incoming traffic, provider billing windows and non-WarpBay workloads can still exhaust a free tier. Monitor provider dashboards and retain headroom; no unlimited/zero-exhaustion guarantee is possible.
- The restricted screening role atomically reserves attempts on claim, protecting retry and concurrent worker paths. Database size is checked before admission and claims; oversized evidence becomes a review result rather than filling storage. The admin console reports actual database bytes; no source data is deleted. Existing legacy scheduled crawling is paused, and externally billed AI calls are disabled in hosted free-only mode.
- Job directory returns 50 summaries/page and result views return 25/page. Catalog grouping, decision ranking, filters and pagination occur in PostgreSQL, so complete observations are not sent to the web app just to display 25 companies. Catalog exports are 1,000 companies per part; job exports are 500 observations per part, with response-size guards, query deadlines and retry instructions. Lower polling frequency and manual refresh preserve serverless usage. Legacy records remain stored.
- Built-in admins manage invitations, revoke access, set viewer/operator roles, review recent account/resource changes and control quotas. Viewers read/export, operators also scan and review; admin routes verify roles on the server. No existing account was elevated.
- Strict ownership classification remains unchanged because offline evaluation did not establish a safe precision-preserving promotion rule. See QUALITY_IMPROVEMENT.md for benchmark results and the next adjudication priorities.
