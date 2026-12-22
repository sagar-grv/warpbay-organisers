# Production readiness status

Reviewed against `README.md` on the current `main` commit `fa376db3ff8f1b1dd19b9a7fed47f6dde052574f`, and preview commit `774e87d50f7f9ef969edba03c1d1fd8e7352fbdd`.

## Implemented in the preview prototype

- Job-specific screening, atomic task claims, retry leases, pause/resume and cancellation are in `lib/screen-queue.js`, `lib/screen-postgres.js` and `supabase/screening.sql`.
- Retrieved page evidence is saved in `screen_pages` and stored-page reevaluation is available through the jobs API.
- The new screening results use server-side filtering and paging through `readPage` in `lib/screen-postgres.js`.
- The focused Jobs workflow, review decisions, export paths and per-job sales pipeline are implemented in the job API and `app/Jobs.js`.
- Main-branch allow-list, session and CSRF protections remain in `proxy.js` and the auth helpers.
- GitHub Actions runs `npm test` and `npm run build` on main and the lead-intelligence preview branch.
- The user-facing product focuses on screening and qualification, with sales review and export in the same workflow.
- The crawler uses an HTTPS DNS fallback when local and direct DNS resolvers fail, while still rejecting private-address results.

## Remaining before production use

1. **Hosted worker.** A Cloud Run worker image and Cloud Build configuration are included in `Dockerfile.worker` and `cloudbuild.worker.yaml`. Scheduled executions exit after 15 idle seconds, but the worker is not deployed. Configure a GCP project, restricted runtime service account, secret, egress policy and Cloud Scheduler, then verify jobs complete while the laptop is offline.
2. **Consistent classification evidence and presentation.** The legacy crawler in `lib/scrape.js` and the new screening workflow in `lib/jobscan.js` call the shared role classifier in `lib/decide.js`. Check the same mapping across remaining legacy result and export views.
3. **Quality gate.** `scripts/evaluate-full.mjs` produces private reports, but there is no approved, independently adjudicated evaluation set or CI accuracy threshold gate. Historical labels contain contradictions, so current scores should not be treated as a merge gate.
4. **Recall and availability.** The fresh 1,310-site benchmark remains below the requested recall target: 85.64% provisional reference precision and 46.13% recall. The same-evidence rules comparison reached 87.01% precision and 45.83% recall. The evaluator supports an AI pilot on saved evidence, but no NVIDIA credential was available and no AI result has been measured. Independently reviewed labels are needed before treating benchmark scores as a quality gate.
5. **Hosted-scale verification.** Run multi-worker contention, crash/restart, lease expiry, large-job pagination, rate limiting, abuse controls and backup/restore checks on a dedicated staging database.
6. **Deployment operations.** Document alerting, worker restarts, database migration and rollback, encrypted secret rotation, retention and export handling. Confirm ownership of hosting, AI and database costs.

## Current branch and release state

The current `main` commit is `fa376db3ff8f1b1dd19b9a7fed47f6dde052574f`. The preview branch contains `main` with no commits behind and adds the focused job workflow, crawler improvements, worker path, evaluation guide, and preview-only database migration.

The latest `main` changes are the security pass (PR #12), a README rewrite (PR #13), and an architecture-brief README update (PR #14). The security pass adds per-request allow-list checks, same-site mutation checks, an emergency password account, a shared 12-hour session lifetime, and more activity logging. The emergency admin role is now consistently included in the preview allow-list/admin policy and has a regression test. The README on `main` still describes the older broad Research, Board, Trends and Ask AI surfaces; the preview's main workflow is the focused Jobs and lead qualification flow.

Local verification of the preview source (Node 26.13.1; the project and GitHub workflow use Node 22):
- `npm test`: 47 passed, 0 failed.
- `npm run lint`: passed with 0 errors and 0 warnings.
- `npm run build`: passed after moving the request gate to the supported `proxy.js` convention.

No Chrome/browser end-to-end test was run, per the user's instruction. The offline full ICP replay is reported above; it is not a live recrawl and did not meet the recall target.

At the time of this update, the latest preview Vercel check was pending and GitHub reported no Actions run for the connector-authored commits. Local checks do not establish that the Node 22 workflow ran or that the hosted application works. Local checks do not establish that the Node 22 workflow ran or that the hosted application works.

The additive worker lease migration is committed in `supabase/migrations/20261222_screen_worker_singleton_lease.sql`, but it has not been applied. The Supabase connector could not apply DDL to the existing project, and the restricted screening login cannot create schema objects. The hosted worker is not deployed, the NVIDIA pilot remains unrun, and hosted concurrency/crash recovery, backup/restore, and browser workflow acceptance remain outstanding.