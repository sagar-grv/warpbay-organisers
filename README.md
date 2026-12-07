# WarpBay Organisers

Dashboard that scans organiser websites for contact details and upcoming events, writes them to a Google Sheet, and shows them with search, filters, map, calendar, saved views, lists, CSV import, discovery, scheduling and Ask AI.

Next.js 16, React 19, Google Sheets API, free-tier hosting on Vercel. Sign-in is Google OAuth with an allowed-accounts list (App Users tab) plus an admin password fallback.

## Setup
Copy `.env.example` to `.env.local` and fill the values. Use a service account that has edit access to your own sheet. Never commit real values.

## Scripts
`npm run dev`, `npm run build`, `npm run lint`.
