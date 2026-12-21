# Lead intelligence preview

See [preview setup and worker configuration](docs/PREVIEW_DEPLOYMENT.md) for the modular screening workflow, test commands and isolated database access.
# WarpBay Organisers

A private dashboard that reads event-organiser websites, decides whether each company actually runs its own conferences, exhibitions or trade shows, and keeps the contact details and upcoming events it finds on the page.

- Live: https://warpbay-organisers.vercel.app
- Code: https://github.com/sagar-grv/warpbay-organisers

## What it does

- **Import.** A CSV or Excel of website URLs, pasted URLs, or Discover. Each upload is its own job with its own crawl depth, screening conditions and output fields. Jobs never merge into each other.
- **Scan.** Depth 1 reads the home page, depth 2 adds the internal contact, about and events pages, depth 3 adds the home pages of outside sites linked from those pages. Every same-site anchor is treated as a page, event-like links first, and robots.txt is respected. A field stays empty unless the page shows it.
- **Decide.** Keyword rules make the first call, from two lists taken from WarpBay's own documents: 25 or more No matches is an automatic No, more No than Yes is a No, more Yes than No goes forward, a tie becomes needs review, and booth and stand builders are excluded outright. AI is a second opinion, called only where the rules are unsure, and every value it returns is checked against the page text. A Yes needs evidence on the organiser's own site: an event, a listing of its events, or a plain self-description. A name that sounds similar is not evidence, and venue or media self-descriptions are a hard No.
- **Extract.** Organiser name, email, phone, address, description, upcoming events with the page they came from, and a conference / exhibition / awards type only where the site says so itself. Each field carries where it came from and how sure the app is; the footer email is compared against the site's own domain, and a mismatch is shown rather than hidden.
- **Work the list.** Research table with filters (fit, category, country, state, city, has email, has address, has events, minimum confidence), plus card, map, calendar and people views and saved views. Qualify shows the evidence behind every verdict and the score broken into its four parts. Leads runs a pipeline with an editable ICP and a fit score that explains every point. Duplicates merges with undo, Trash restores anything deleted (per row or per batch), Trends charts events, places and data quality, the Board ranks competing events by shared exhibitors, and Ask AI turns a plain question into a filter. Exports are CSV and Excel, of whatever is on screen.

## Requirements it covers

| Requirement | Where it lives |
| --- | --- |
| Keep only companies that actually run events, by intent keywords | `lib/decide.js`, lists in `lib/keywords.json` |
| Conference / Summit, Awards, Exhibition / Trade show, only as the site says | `lib/qualify.js` type step, shown on Qualify |
| Organiser name, email, phone, address, description | `lib/fields.js`, `lib/scrape.js` |
| Upcoming events with their link and the page text | `lib/qualify.js`, shown per row and in Trends |
| Website domain matching (footer email vs site domain) | `lib/qualify.js` domain step |
| Scores, and a reason for every verdict | Qualify page, `scoreParts` |
| Country, state and city | `r.loc`, filters on the Research list |
| One upload = one job, no duplicate URLs, retries | `lib/jobs.js`, `supabase/jobs.sql` |
| Soft delete with a Trash view and restore | `app/Trash.js`, `app/api/hide/route.js` |
| Lead pipeline with an editable ICP | `app/Leads.js`, `lib/icp.js` |
| Google sign-in on an allow-list, admin password fallback, activity log | `lib/users.js`, `lib/activity.js`, `app/Access.js` |

## How a scan and a job run end to end

1. An upload or a paste creates a job row and one task row per URL, in Supabase.
2. The Scan, Qualify, Enrich, Render or Jobs button dispatches a GitHub Actions workflow (`scan.yml`) with the job id, the batch size and the depth.
3. The workflow runs `scripts/scan-runner.mjs` on the runner. In job mode it claims only that job's queued URLs; otherwise it works the general queue.
4. The runner crawls each site with Crawlee and Cheerio, with headless Chromium for JavaScript-only pages, and applies the rules in `lib/`.
5. It writes the result back to Supabase: a task result row, the qualify row with the full evidence, and any exhibitor lists it found.
6. Task rows are append-only. One URL is one task, every state change is a new row, and the newest row per job and URL wins, so a duplicate delivery cannot create a second result and a crash mid-job does not lose what already finished.
7. The app reads the derived list from `/api/rows`, which caches the built payload for 20 seconds and serves it with an ETag, and keeps incremental polls on a separate path so they can never overwrite the shared payload.
8. A stuck task is requeued after ten minutes, and the autopilot workflow fills empty contact fields once a day.

## How it runs

- **Next.js 16 and React 19 on Vercel.** Pages and API routes in one project. `middleware.js` gates every route: a signed session cookie, a Google session, or the cron secret for the autopilot.
- **Crawling does not run on Vercel.** Vercel's fair-use policy bans crawlers on every plan, so the buttons dispatch a workflow and the crawl runs on a GitHub Actions runner (`scripts/scan-runner.mjs`, Crawlee with Cheerio, Chromium for JavaScript-only sites).
- **Storage is Supabase Postgres**, read and written over the REST API. `STORAGE=supabase` selects it. The Google Sheets adapter is kept as a fallback, and the original sheet is never written to: the app only ever writes its own tables, or tabs whose names start with `App`.
- **AI is a second opinion, not the decider.** NVIDIA's OpenAI-compatible endpoints are tried first, Gemini is the fallback, and any other compatible endpoint can be plugged in with `AI_COMPAT_BASE` / `AI_COMPAT_KEY`. With no key at all the rules still decide and the reason says the AI step was skipped.
- **Sign-in** is Google OAuth against an allow-list in the `users` table, with `ADMIN_EMAILS` as the bootstrap admin and an admin password fallback. Every create, edit and delete is written to the activity table with a name against it.

## Deployment

- The project is `warpbay-organisers` on Vercel, on the Hobby team, with the domain `warpbay-organisers.vercel.app`.
- The project is connected to this GitHub repository. `main` deploys to production on every merge, and every pull request gets its own preview deployment. Before that connection existed the project only ever received CLI deploys, which is why merged work could sit on `main` without going live; the fix was connecting the repository in Project Settings, Git.
- Vercel builds and serves the app only. Nothing crawls inside a Vercel function, and there is no Vercel cron; the scheduled work lives in GitHub Actions.
- Environment variables live in the Vercel project settings and are documented in `.env.example`. The workflows read repository secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, and `WARPBAY_CRON_SECRET` for the autopilot.
- A deploy is only done when the site serves the new build. Check the deployment's commit in Vercel against `main`, then open the live URL and confirm the change is there.

## Accuracy, measured

These are the numbers as measured, not a claim:

- On the 11 December cleanup pass, of the rows the app had called an organiser, 32.2% held up, 39.8% were dropped as not organisers, and 28% went to review.
- Recall was measured on 12 December against 20 known organisers from the IEIA register: 10 found outright, 3 sent to review, 7 missed. Three of the misses were the venue guard reading a venue name on an organiser's page, four were keyword weighting on sites that do name their events.

Both are work in progress. The rule lives in `lib/qualify.js` and `lib/decide.js`; the keyword lists are `lib/keywords.json` and the reference organisers are `lib/marked.json`.

## Upcoming changes

From his own architecture brief ("WarpBay New Architecture and Agent Instructions", 13 December), in his order. Each step is one pull request, tested before it goes live. Steps 1 and 2 are shipped; the rest have not been started.

1. **Make jobs run correctly.** Shipped (PR #11). The runner takes a job id, claims that job's queued URLs and writes each URL's state back; a task stuck in "running" for more than ten minutes returns to queued.
2. **Fix security.** Shipped (PR #12). The allow-list is checked on every request, one session lifetime is defined in one place, the shared password is limited to one emergency admin, and every mutating endpoint goes through one helper that checks CSRF and writes the activity log. Exported values that start with `=`, `+`, `-` or `@` are prefixed so a spreadsheet cannot run them.
3. **Store crawled pages.** A `pages` table (url, depth, text, text_hash, status, error_class, fetched_at), with the crawler fetching and storing only and never deciding. Failures carry a cause class (dns, tls, timeout, bot_block, not_found, server_error, robots, empty), each with its own retry rule, and the fetch ladder runs cheapest first. Done when a rule change can be re-evaluated from stored pages without a new crawl.
4. **One verdict function.** One pure `classify(facts, ruleset)`, and no other code may write the verdict: `lib/derive.js` and `lib/store.js` stop changing the organiser field. Output becomes organiser, not_organiser, review or unreadable, decided by role rather than by counting words, with booth and stand builders, wedding planners, venues, media houses, agencies and software vendors excluded.
5. **Real queue.** `jobs` and `job_urls` tables, work claimed in one statement with `FOR UPDATE SKIP LOCKED`, unique on (job_id, url). Scan, retry, gap fill and the daily autopilot all become job types.
6. **Paged reads.** A `row_view` view joining the organiser, the latest human decision and the latest verdict; `/api/rows` returns 30 rows a request with filtering, sorting and counts done in the database, instead of re-deriving the whole dataset on every load.
7. **Clear user interface.** Four screens only: Jobs, Organisers, Review, Leads, with Duplicates and Trends under an Advanced menu. One status bar per job with an estimated time left, Failed grouped by error class with its own download, and a one-line reason next to every verdict. No change to colours or visual style.
8. **Quality gate.** An `eval_set` built from his marked organisers, negative examples and the IEIA list, one command that prints precision, recall and the missed names, and a pull request check that fails if either number drops.
9. **One-time cleanup, only after his approval in writing.** Mark the stuck "running" tasks abandoned, re-run the verdict on rows that have stored evidence, and keep the verdicts made under the old rule as a labelled historical run.

## Not built yet

- Automated outreach email. The pipeline tracks stages; it does not send.
- Watched-event alerts. Agreed in principle, paused, not built.
- The similarity method against the 20 marked organisers needs a sign-off before it is trusted for filtering.
- What comes after the score (owner assignment, follow-up cadence) is not defined yet.

## Local development

```
npm install
npm run dev     # http://localhost:3000
npm run lint
```

With no store configured the app falls back to a JSON file named by `STORE_FILE`, which is enough for local work. Scans run in-process when the app is not on Vercel, so the crawler can be exercised locally without the runner.

## Database

`supabase/schema.sql` creates the tables. Apply it once in the Supabase SQL editor. `supabase/jobs.sql` and `supabase/qualify.sql` hold the job, task and qualification tables.

## Layout

```
app/            pages and API routes (page.js is the Research list)
lib/            crawler, extraction, rules, decision, store adapters
scripts/        scan-runner.mjs, the crawler entry point for the runner
supabase/       schema and the job and qualification tables
.github/        scan.yml (crawler) and autopilot.yml (gap filling)
docs/           ARCHITECTURE.md, the design notes behind the pipeline
```
