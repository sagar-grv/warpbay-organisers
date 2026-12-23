# Production readiness status

Reviewed against `README.md` on the current `main` commit `fa376db3ff8f1b1dd19b9a7fed47f6dde052574f`, and preview commit `12c762fd156818094893f67f212f23925aa20195`.

## Implemented in the preview prototype

- Job-specific screening, atomic task claims, retry leases, pause/resume and cancellation are in `lib/screen-queue.js`, `lib/screen-postgres.js` and `supabase/screening.sql`.
- Retrieved page evidence is saved in `screen_pages` and stored-page reevaluation is available through the jobs API.
- The new screening results use server-side filtering and paging through `readPage` in `lib/screen-postgres.js`.
- The focused Jobs workflow, review decisions, export paths and per-job sales pipeline are implemented in the job API and `app/Jobs.js`.
- Main-branch allow-list, session and CSRF protections remain in `proxy.js` and the auth helpers.
- GitHub Actions runs `npm test` and `npm run build` on main and the lead-intelligence preview branch.
- The user-facing product now focuses on screening and qualification, with sales review and export in the same workflow.

## Remaining before production use

1. **Hosted worker and preview database.** A Cloud Run worker image and Cloud Build configuration are included in `Dockerfile.worker` and `cloudbuild.worker.yaml`, with setup and verification steps in `docs/CLOUD_RUN_WORKER.md`. The worker is not deployed yet. The additive singleton-lease migration has now been applied to the existing WarpBay Supabase project; RLS and the restricted role's acquire/release grants were verified. The restricted connection is present in local preview configuration, but Vercel's preview environment still needs `SCREEN_DATABASE_URL` and preview settings. This environment has no Vercel token or authenticated CLI, so those settings could not be added yet. Configure Vercel preview variables and a real GCP project, restricted runtime service account, secret, egress policy and Cloud Scheduler, then verify jobs complete while the laptop is offline.
2. **Consistent classification evidence and presentation.** The legacy crawler in `lib/scrape.js` and the new screening workflow in `lib/jobscan.js` call the shared role classifier in `lib/decide.js`. The legacy path now sends retrieved same-site pages through that classifier. A regression check confirms the `org` and `qual.verdict` outputs agree for an organiser identified on an internal page. Preserve keyword counts as diagnostics and explicit human edits as user decisions. Check the same mapping across remaining legacy result and export views.
3. **Quality gate.** `scripts/evaluate-full.mjs` produces useful private reports, but there is no approved, independently adjudicated evaluation set or CI accuracy threshold gate. GitHub Actions now runs the regression tests and production build on the main and preview branches. Historical labels contain contradictions, so turning the current scores directly into a merge gate would encode label errors.
4. **Recall and availability.** The fresh 1,310-site benchmark remains below the requested recall target. Its 85.64% reference precision and 46.13% recall also use provisional labels. The same-evidence comparison reached 87.01% precision and 45.83% recall. The homepage crawler now retries one transient network, timeout or server failure once on the same origin; the saved-evidence benchmark cannot measure that network change. The full ICP evaluator supports a balanced AI pilot on saved evidence, but the NVIDIA credential is not configured and no AI result has been measured. Independently reviewed labels are also needed before treating benchmark scores as a quality gate.
5. **Hosted-scale verification.** Run multi-worker contention, crash/restart, lease expiry, large-job pagination, rate limiting, abuse controls and backup/restore checks on a dedicated staging database. The current local tests and three-site preview smoke do not prove these hosted operating conditions.
6. **Deployment operations.** Document alerting, worker restarts, database migration and rollback, encrypted secret rotation, retention and export handling. Confirm ownership of the ongoing hosting, AI and database costs.

## Current branch and release state

GitHub confirms the preview branch includes the latest `main` changes. GitHub Actions passed tests, lint and the production build for preview commit `12c762fd156818094893f67f212f23925aa20195`; Vercel reported success for that commit. The hosted worker and Vercel database environment are not configured, and the recall target remains unresolved, so the system is still a preview prototype, not a production-ready service.

