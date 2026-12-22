# Production readiness status

Reviewed against `README.md` on the current `main` commit `fa376db3ff8f1b1dd19b9a7fed47f6dde052574f`, and preview commit `774e87d50f7f9ef969edba03c1d1fd8e7352fbdd`.

## Implemented in the preview prototype

- Job-specific screening, atomic task claims, retry leases, pause/resume and cancellation are in `lib/screen-queue.js`, `lib/screen-postgres.js` and `supabase/screening.sql`.
- Retrieved page evidence is saved in `screen_pages` and stored-page reevaluation is available through the jobs API.
- The new screening results use server-side filtering and paging through `readPage` in `lib/screen-postgres.js`.
- The focused Jobs workflow, review decisions, export paths and per-job sales pipeline are implemented in the job API and `app/Jobs.js`.
- Main-branch allow-list, session and CSRF protections remain in `middleware.js` and the auth helpers.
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

The preview branch is 24 commits ahead of and 0 behind current `main`. GitHub Actions passed the full test suite and production build for the readiness update at `a686fafaf52ed18b3177c9381fb6624997b902ea`; Vercel reports a successful preview deployment. The latest application code change before that documentation update was `774e87d50f7f9ef969edba03c1d1fd8e7352fbdd`. The preview app flow remains unverified because the deployment redirects to Vercel login, the connected Supabase account exposes no projects, and no hosted worker is deployed. The recall target remains unresolved, so this is still a preview prototype rather than a production-ready service.
