# WarpBay organiser screening

WarpBay helps the sales team find genuine event organisers, review the evidence behind each result, and work verified organisers as sales leads.

## The main workflow

1. **Create a screening job.** Paste websites or upload CSV, TSV or Excel. Label the website column `Website` for the most reliable detection. Before you start, review the unique domains, skipped entries and any budget warning. Replacing or clearing a file cannot silently submit the old list. Each job is independent; the default crawl checks the home page plus relevant pages on the same website.
2. **Review results.** Visible, active batches refresh automatically. Idle, paused or budget-blocked views avoid recurring reads; use Refresh to check again. Follow progress, inspect organiser evidence and extracted contact/event details, retry failures, and make human decisions where the website evidence is uncertain.
3. **Work verified leads.** Move verified organisers through the sales stages and export the selected results.

The decision is based on evidence from the organiser's own website. External event listings and service-provider claims do not prove that a company organises events. AI can provide a second opinion for ambiguous results when a provider is configured; evidence remains visible for review.

## Why the workspace is focused

The core business outcome is a trustworthy prospect list that sales can act on. The Research dashboard, separate scans, boards, trends, Discover and Ask AI were removed from the daily navigation because they split attention across research tools before an organiser is verified. Duplicate handling, qualification, evidence review, retry and export now sit in the screening workflow. Legacy components and data remain in the repository for compatibility, but they are not mounted in the focused workspace.

## Run and test locally

Use Node.js 22. From the project root:

```powershell
npm ci
Copy-Item .env.example .env.local
```

Edit `.env.local` and set a strong local `APP_PASSWORD`, your `EMERGENCY_ADMIN_EMAIL`, and `STORAGE=local`. Leave hosted database and provider credentials blank for a local-only smoke test.

Start the app and the worker in separate terminals:

```powershell
npm run dev
```

```powershell
npm run worker
```

Open [http://localhost:3000](http://localhost:3000), sign in, and upload `examples/upload-sample.csv` or paste a small set of public websites. Confirm that a job starts, results arrive, evidence links open, and retry/review/export work. For a useful manual accuracy check, include at least one known event organiser and one known venue or event service provider, and compare the verdicts with the cited pages. Keep this smoke set small; do not use the full private ICP data for an ad hoc UI check.

Run the automated checks:

```powershell
npm test
npm run build
```

The preview GitHub Actions quality workflow runs unit tests, lint and the production build. The current `main` branch does not yet include this workflow.

See the [testing guide](docs/TESTING_GUIDE.md) for the local end-to-end smoke check, full ICP baseline, saved-evidence AI pilot and hosted worker acceptance steps.

## Full ICP evaluation

Copy your private `ICP.xlsx` and `ICP - Clean Data.csv` files into the project `data/` folder first. That folder is ignored by Git so the company dataset and result workbooks stay local. Run:

```powershell
node scripts/evaluate-full.mjs --target-pass
```

The report is written under `data/evaluation/full-icp/target-pass/`. For a small AI pilot, put `NVIDIA_API_KEY=...` in the ignored local `.env.ai.local` file and run `npm run evaluate-full -- --ai --ai-limit=40`. This tests a balanced sample of saved, readable, unresolved results with exact-quote semantic verification and reports baseline-versus-AI precision and recall. Expand to `npm run evaluate-full -- --ai` only if both measures improve. Benchmark labels conflict, so treat scores as provisional until the evaluation set is independently reviewed. The latest non-AI pass measured 85.64% reference precision and 46.13% reference recall; it did not meet the requested recall goal. See [production readiness](docs/PRODUCTION_READINESS.md) for the controlled comparison and remaining gaps.

## Deployment status

The preview branch includes the job workflow, restricted PostgreSQL screening access, CI quality checks, and a Cloud Run worker image/configuration. The hosted worker has not been deployed. Follow [preview setup](docs/PREVIEW_DEPLOYMENT.md) for database/app setup and [Cloud Run worker setup](docs/CLOUD_RUN_WORKER.md) for hosted execution.

This is still a preview, not a production-ready service. A GCP project and region are required to deploy the worker. A local NVIDIA API credential is required to run the approved AI comparison. Hosted contention, recovery, backup/restore, monitoring and the recall target also remain to be verified.
