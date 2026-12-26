# Testing guide

Use this guide to check the focused organiser-screening workflow from local development through hosted worker verification. Keep the private ICP workbook, CSV, API keys and generated reports out of Git.

## 1. Automated checks

Use Node.js 22 from the project root:

```powershell
npm ci
npm test
npm run lint
npm run build
```

GitHub Actions runs tests, lint and a production build. Pull requests from `studio/` branches additionally open the built app in a browser, sign in to an isolated SQLite fixture, exercise the import/review/directory/admin flows and check responsive layouts. That smoke test does not contact production or crawl the fixture websites. A green build verifies code and packaging; it does not verify live website access, database configuration or organiser accuracy.

## 2. Local end-to-end smoke test

Copy `.env.example` to `.env.local`. Set a strong local `APP_PASSWORD`, `EMERGENCY_ADMIN_EMAIL`, and `STORAGE=local`. Leave hosted database and AI provider settings blank.

Start the app and worker in separate terminals:

```powershell
npm run dev
```

```powershell
npm run worker
```

Open `http://localhost:3000`, sign in, and create a small job using `examples/upload-sample.csv`. Check that:

1. Import a comma-, semicolon- or tab-separated list (or a multi-sheet Excel workbook). Compare the unique-domain count with the preview, expand **Review skipped entries**, and check the examples. Replace the file with an invalid file and confirm **Screen** is disabled; dismiss it and reselect the correct file. Nothing is queued until you press **Screen**.
2. Job progress changes from queued to completed or failed.
3. Results show evidence URLs and the reason for the classification.
4. A failed crawl stays in **Failed** and does not become **Not organiser**.
5. A review decision is saved, retry works for a retryable failure, and export opens as a usable CSV.
6. Pause, resume and cancel prevent later claims as expected.

For scanner smoke coverage, add a few known organiser, venue and event-service websites. Review the cited first-party pages before accepting any classification. A 10-site smoke test is useful for diagnosing failure categories; it is too small to establish recall or precision.

The homepage crawler retries a transient network, timeout or server error once on the same origin before trying its existing public origin fallbacks. It does not retry robots denials, blocked requests, or HTTP 401, 403 and 429 responses.

## 3. Full ICP rules baseline

Place the private `ICP.xlsx` and `ICP - Clean Data.csv` files in the ignored `data/` directory. Then run:

```powershell
npm run evaluate-full -- --target-pass
```

The evaluator deduplicates by domain, records checkpoints, and writes reports under `data/evaluation/full-icp/target-pass/`. It crawls public websites and can take a while. If interrupted, rerun the same command to resume from saved checkpoints. After a completed baseline, optionally retry eligible temporary failures:

```powershell
npm run evaluate-full -- --target-pass --recover
```

Review `summary.json`, `results.csv` and `ICP-full-results.xlsx`. Track verified organisers, not-organisers, needs-review, failed, and the reference-label precision and recall separately. Conflicting labels are excluded; the historical labels are provisional. A failed or unresolved positive reference counts against recall. Do not count a failed crawl as evidence that a company is not an organiser.

## 4. AI pilot on saved evidence

First complete the full rules baseline. Save the provider key in the ignored `.env.ai.local` file at the project root (for NVIDIA, use `NVIDIA_API_KEY=...`). Do not commit or paste the key into chat.

Run a balanced pilot of 40 labelled, readable, unresolved websites:

```powershell
npm run evaluate-full -- --ai --ai-limit=40
```

This reuses saved first-party page evidence and does not re-crawl the pilot. Compare baseline and AI metrics in the generated `summary.json`. Expand to all eligible unresolved saved evidence only when `expandOnlyIfBothImprove` is `true`:

```powershell
npm run evaluate-full -- --ai
```

The AI pilot is a measured experiment, not a guarantee of 80–90% recall. Keep the original full-dataset baseline and report alongside the pilot; do not judge the change from the 40-site sample alone.

## 5. Hosted preview and worker

For the Vercel deployment, the hosted screening worker uses GitHub Actions, separate from the laptop. See [architecture and free-resource limits](ARCHITECTURE.md). Cloud Run is an alternative, not a prerequisite. Keep preview data isolated; a successful UI test with synthetic inputs is not a production scan.

On a disposable test job, verify that two scheduled triggers do not start two active crawlers, task claims remain unique, a worker crash is recovered after task lease expiry, and pause/cancel are respected. Confirm evidence and result pages load in the app, then repeat with the laptop worker stopped. Do not use a production job for crash or concurrency testing.

## Current measured status

See the [quality baseline](QUALITY_IMPROVEMENT.md) for the current saved-evidence rules replay: 83.96% precision and 46.73% recall against provisional labels. An import or UI fix does not change the classifier or establish a new accuracy result.

