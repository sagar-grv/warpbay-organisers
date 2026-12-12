# WarpBay Organisers

A private dashboard that reads event-organiser websites, decides whether each company actually runs its own conferences, exhibitions or trade shows, and keeps the contact details and upcoming events it finds on the page.

Live: https://warpbay-organisers.vercel.app

## What it does

- **Import.** A CSV or Excel of website URLs, pasted URLs, or Discover. Each upload is its own job with its own crawl depth, screening conditions and output fields. Jobs never merge into each other.
- **Scan.** Depth 1 reads the home page, depth 2 adds the internal contact, about and events pages, depth 3 adds the home pages of outside sites linked from those pages. A field stays empty unless the page shows it.
- **Decide.** Keyword rules make the first call, from two lists taken from WarpBay's own documents: 25 or more No matches is an automatic No, more No than Yes is a No, more Yes than No goes forward, a tie becomes needs review, and booth and stand builders are excluded outright. AI is a second opinion, called only where the rules are unsure, and every value it returns is checked against the page text. A Yes needs evidence on the organiser's own site: an event, a listing of its events, or a plain self-description. A name that sounds similar is not evidence.
- **Work the list.** Research table with filters and table, card, map and calendar views; Qualify evidence; Leads pipeline with an ICP score; Duplicates with undo; Trends; Trash with restore; Ask AI; exports per view or per job.

## How it runs

- Next.js 16 and React 19 on Vercel. Pages and API routes in one project.
- **Crawling does not run on Vercel.** Vercel's fair-use policy bans crawlers on every plan, so the Scan button dispatches `.github/workflows/scan.yml` and the crawl runs on a GitHub Actions runner (`scripts/scan-runner.mjs`). The crawler is Crawlee with Cheerio, with headless Chromium for JavaScript-only sites.
- **Storage is Supabase Postgres**, read and written over the REST API. `STORAGE=supabase` selects it. The Google Sheets adapter is kept as a fallback, and the original sheet is never written to: the app only ever writes its own tables, or tabs whose names start with `App`.
- **Jobs and tasks are append-only.** One URL is one task row, every state change is a new row, and the newest row per job and URL wins. A duplicate delivery of the same task cannot create a second result, and a crash mid-job does not lose what already finished.
- **Sign-in** is Google OAuth against an allow-list in the `users` table, with `ADMIN_EMAILS` as the bootstrap admin and an admin password fallback. Every create, edit and delete is written to the activity table with a name against it.

## Environment

Copy `.env.example` to `.env.local` and fill it in. Never commit a filled copy.

Required: `APP_PASSWORD`, `STORAGE`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GITHUB_DISPATCH_TOKEN`, `GITHUB_REPO`.

Optional: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Google sign-in, `SHEET_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON` for the Sheets fallback, `GEMINI_API_KEY` or `NVIDIA_API_KEY` for the AI second opinion.

In production the same names live in the Vercel project settings. The workflows also read repository secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, and `WARPBAY_CRON_SECRET` for the autopilot.

## Local development

```
npm install
npm run dev     # http://localhost:3000
npm run lint
```

With no store configured the app falls back to a JSON file named by `STORE_FILE`, which is enough for local work. Scans run in-process when the app is not on Vercel, so the crawler can be exercised locally without the runner.

## Database

`supabase/schema.sql` creates the tables. Apply it once in the Supabase SQL editor. `supabase/jobs.sql` and `supabase/qualify.sql` hold the job, task and qualification tables.

## Accuracy, measured

These are the numbers as measured, not a claim:

- On the 11 December cleanup pass, of the rows the app had called an organiser, 32.2% held up, 39.8% were dropped as not organisers, and 28% went to review.
- Recall was measured on 12 December against 20 known organisers from the IEIA register: 10 found outright, 3 sent to review, 7 missed. Three of the misses were the venue guard reading a venue name on an organiser's page, four were keyword weighting on sites that do name their events.

Both are work in progress. The rule lives in `lib/qualify.js` and `lib/decide.js`; the keyword lists are `lib/keywords.json` and the reference organisers are `lib/marked.json`.

## Layout

```
app/            pages and API routes (page.js is the Research list)
lib/            crawler, extraction, rules, decision, store adapters
scripts/        scan-runner.mjs, the crawler entry point for the runner
supabase/       schema and the job and qualification tables
.github/        scan.yml (crawler) and autopilot.yml (gap filling)
docs/           ARCHITECTURE.md, the design notes behind the pipeline
```
