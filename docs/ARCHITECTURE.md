# WarpBay Organisers: product architecture

Goal: find event organisers that fit Sagar's ICP, qualify them with his rules, and keep one trusted database.
Status labels: BUILT (on branch feat/whr-parity), PROPOSAL (not built, needs Sagar's explanation or yes).

## 1. Pipeline (his ICP PDF, in order)
1. Input: URLs in Inputs/Discovery/Import. BUILT
2. Scan queue: scan button, daily cron, and "Qualify next 5" batch. Small batches, 40s time-out per site, failed sites move on. BUILT
3. Crawl layer: Crawlee (free, Apache-2.0, Node, runs inside the app, no browser, no paid service). Follows every same-site anchor tag as a page (event-like links first, depth 2, 12 pages max, robots.txt respected, public addresses only). BUILT
3a. Optional Firecrawl backend (OFF by default): only for near-empty JS pages, capped at 900 credits/month so it stays inside the 1,000 free. Crawlee is always the fallback. BUILT, UNTESTED (no key)
3b. Scrape: meta title, description, header, footer, overview, contact pages, event pages (up to 5 extra), exhibitor lists (robots.txt respected). BUILT
4. Keyword check: Yes vs No lists (Doc 1, Doc 2). 25+ No = automatic No. More No = No. More Yes = Next stage. Tie = Needs review. Booth builders = No. BUILT
5. Website domain matching: footer email domain vs site domain. BUILT
6. Event pages and upcoming events: only clear future dates count. BUILT
7. Score (volume of relevant data): upcoming events, event pages, event details, working links, 25 each. Below 30 or No = Irrelevant, excluded. BUILT (30 is my default)
8. Similarity to the 20 marked organisers. BUILT (needs his OK on method)
9. Stages after score: NOT DEFINED by him. PROPOSAL only: outreach list, owner assignment, follow-up status.

## 2. Data model (Supabase, 13 tables + qualify)
organisers (one row per site, scan results), qualify (one row per qualification run, latest wins), participants (exhibitors per event edition), merges, edits, history, activity, views, settings, imports, discovery, inputs, outreach.
Rules: original sheet tabs never written; "delete" = hide; merges never lose data; every change logged in activity.

## 3. Modules
Research (search/filter), Qualify (verdicts, score, reasons), Board (competing events, churn, prospects from exhibitor lists), Discover, Duplicates, Trends, Access.

## 4. Backend switch
STORAGE=supabase uses Supabase, otherwise Google Sheets. Rollback = remove the variable and redeploy. Final sheet re-copy right before cutover.

## 5. Alerts (PROPOSAL, paused)
WhatsApp alert for watched events, max one per day (approved earlier, paused at 2:44 PM). Not built.

## 6. Guardrails
No go-live, merge, deploy or email sending without his yes. Free tools only. No 10Times scraping, WHR data or WHR branding.

## 7. Open questions
alpcord / ia-meetings status; similarity method; score cutoff number; what comes after the score.
