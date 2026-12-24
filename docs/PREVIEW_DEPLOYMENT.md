# Lead intelligence preview

The screening workflow uses independent uploads, a standalone worker, and an isolated set of PostgreSQL screening tables. The branch contains only application code, public sample domains, and technical setup instructions. Private inputs and evaluation records belong in ignored data and requirements folders.

## Local development

Copy .env.example to .env.local, set a random APP_PASSWORD and your local emergency admin email, use STORAGE=local, and run:

    npm ci
    npm run dev
    npm run worker

Run npm test and npm run build for verification. AI providers are optional.

## Hosted preview

Create the screening tables with supabase/screening.sql. When using an existing database, create a dedicated login role and grant only the screening permissions described by supabase/preview-screen-role.sql. Set SCREEN_DATABASE_URL to the transaction pooler URI for that role, plus SCREEN_PREVIEW_ENABLED=1 and the preview login environment. The Vercel preview refuses requests until these preview-specific settings are configured. Existing legacy data credentials are unnecessary.

Run the worker with the same restricted connection either on another machine or with the preview-branch scan workflow and its WARP_PREVIEW_DATABASE_URL secret. Set SCREEN_EXTERNAL_WORKER=1 when an independent worker is polling tasks. A GitHub dispatch token and explicit branch ref can be configured separately for automatic workflow dispatch.

The preview branch workflow is manually triggered and scoped to the preview branch. Its auto-pilot production workflow is disabled outside main. For a persistent hosted worker, use [the Cloud Run worker guide](CLOUD_RUN_WORKER.md); the worker exits after 15 idle seconds in the scheduled configuration so empty executions do not occupy the full run window.

For AI validation, first complete the rules baseline and then run the saved-evidence pilot from the README. The pilot is limited to unresolved, readable sites, balances provisional positive/negative references and validation splits, and reports benchmark-wide precision and recall before a full AI run is considered.

