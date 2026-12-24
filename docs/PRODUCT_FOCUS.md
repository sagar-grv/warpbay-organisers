# WarpBay product focus

## Core outcome

Help the sales team identify genuine event organisers, inspect the supporting evidence, and act on qualified sales leads. A user can upload or paste websites, let a screening job run independently, review uncertain results, and export or track verified leads.

## Focused workflow

| Step | What it does | Why it matters |
| --- | --- | --- |
| Screening jobs | Upload CSV or Excel, paste URLs, deduplicate and start a job with contextual screening. | Saves research time and makes repeatable screening possible. |
| All results | View progress, results, contact and event data, evidence and targeted retries. | Makes large batches manageable and recoverable. |
| Review | Inspect evidence, resolve uncertain classifications and retry unsuccessful websites. | Protects the sales team from unsupported claims and gives promising sites another chance. |
| Sales leads | Show verified organisers only, record outreach stages and export the relevant data. | Produces a usable prospect list for sales. |

## Simplified daily workspace

| Previous surface | Decision and reason |
| --- | --- |
| Research dashboard, separate scan and import screens | Combined into the screening jobs flow to reduce repeated setup and context switching. |
| Saved, lists, collections, duplicate management and legacy leads | Removed from navigation. Independent jobs, input deduplication and verified sales leads cover the core workflow. |
| Board and trends | Removed from navigation because the immediate work is verifying organisers and progressing sales leads. |
| Discover and Ask AI | Removed from navigation. Verification quality is the priority. Optional AI-assisted screening remains available with a configured provider. |
| Separate qualify, export and scan history tools | Combined into job results, evidence review, exports and the job directory. |
| Trash and access management | Removed from the everyday workspace. Authentication remains in place. |

Legacy endpoints, components and database records are preserved for compatibility. The focused workspace no longer mounts the previous dashboard.

## Quality improvements

The default is a two-level crawl, with advanced settings collapsed. The results list retrieves only the requested server-side page, and job statistics are aggregated in the database. Evidence preserves source URLs and distinguishes an organiser's own events from external service-provider activity. Review and retry controls are contextual, and verified results can be progressed through sales stages.

The workflow still requires improvements in website accessibility, recall and contact/event extraction before broad production rollout. See PREVIEW_DEPLOYMENT.md for configuration and deployment instructions.


## Qualification and accuracy policy

The Verified leads workspace contains two explicitly distinct categories: **confirmed organisers** based on first-party ownership evidence, and **keyword-qualified leads** based on the requested phrases (Upcoming Events, Events, Get Your Pass, Register Now, Visit Website, Book Your Pass, Event Calendar, Book Your Spot). The latter can also be explicit non-organisers; always inspect the displayed ownership verdict and source before outreach. Only confirmed organisers have sales stages. Export all qualified leads or confirmed organisers separately.

The optional offline word model uses private local weights in ignored `data/models/warpbay-word-lr-v1.json` (or `SCREEN_ML_MODEL_FILE`) to prioritise unresolved websites with an additional ownership witness. Its score is a triage aid, not an ownership probability. The model is trained on historical labels, and hosted workers without private weights continue deterministic scanning. Historical-label evaluation must not substitute for independently reviewed organiser labels.

## Cross-job lead directory

The top-level Lead directory is the durable sales research view. It consolidates successful, non-hidden job observations by website hostname; a job remains the source of truth and previous results stay inspectable. Confirmed, keyword-qualified, unresolved, conflict and actionable filters are independent. The readiness gate checks a recent source job, confirmed ownership without unresolved conflict, source-backed business contact and pre-outreach sales stage. Latest explicit sales stages survive rescans. No email-address deliverability or future buying intent is asserted. The source result, alternate scan history and filtered CSV/Excel are available from the directory. See ARCHITECTURE.md for the implemented system and production gates.
