# Hosted screening worker

The frontend can create screening jobs, but crawls need a separate process. This container runs the existing PostgreSQL-backed worker as a Cloud Run Job. Each execution works available queue tasks for up to 50 minutes and exits after 15 seconds with no claimable work. A database-backed worker lease permits one active screening process; duplicate Cloud Scheduler triggers exit immediately. Task leases still recover work if the active worker crashes.

## Prerequisites

- A Google Cloud project with billing enabled and Cloud Run, Cloud Build, Artifact Registry, Secret Manager, and Cloud Scheduler APIs enabled.
- `gcloud` authenticated to that project with permission to build and publish an image, deploy and execute a Cloud Run Job, create or use service accounts, and access the named secret.
- A screening database and `SCREEN_DATABASE_URL` secret containing the PostgreSQL connection string for the restricted screening role. Keep this role limited to the screening tables and RPCs.
- A dedicated runtime service account with only Secret Manager access to that secret and the permissions required to write worker logs.

Keep the database secret in Secret Manager. Do not put database credentials in the image, source code, command-line arguments, or scheduler request body. Add an optional AI provider key as another secret only after the saved-evidence ICP pilot shows both precision and recall improve. When enabling semantic AI in the worker, set `SCREEN_AI_SEMANTIC=1`; keep the key in Secret Manager.

## Build and deploy

From the project root, choose your project, region, Artifact Registry repository, secret name, and runtime service account. Replace the example values below with resources created in your project.

```powershell
$Project = "your-gcp-project"
$Region = "asia-south1"
$Repository = "warpbay-workers"
$Image = "$Region-docker.pkg.dev/$Project/$Repository/screen-worker:2026-12-22"
$Job = "warpbay-screen-worker"
$RuntimeServiceAccount = "warpbay-screen-worker@$Project.iam.gserviceaccount.com"
$DatabaseSecret = "warpbay-screen-database-url"
$SchedulerJob = "warpbay-screen-worker-every-minute"
$SchedulerServiceAccount = "warpbay-screen-scheduler@$Project.iam.gserviceaccount.com"

gcloud config set project $Project
gcloud artifacts repositories create $Repository --repository-format=docker --location=$Region
gcloud builds submit --config cloudbuild.worker.yaml --substitutions="_IMAGE=$Image" .
gcloud run jobs deploy $Job `
  --image $Image `
  --region $Region `
  --service-account $RuntimeServiceAccount `
  --set-secrets "SCREEN_DATABASE_URL=$DatabaseSecret:latest" `
  --set-env-vars "STORAGE=supabase,WORKER_CONCURRENCY=5,RUN_MINUTES=50,IDLE_EXIT_SECONDS=15,WORKER_LEASE_SECONDS=180" `
  --task-timeout 60m `
  --max-retries 0 `
  --tasks 1

gcloud secrets add-iam-policy-binding $DatabaseSecret `
  --member "serviceAccount:$RuntimeServiceAccount" `
  --role roles/secretmanager.secretAccessor
```

Each scheduled execution exits after 15 seconds with no queued work. This keeps a once-per-minute schedule from leaving empty workers running for their full 50-minute maximum. The worker renews a 180-second singleton lease every minute; concurrent triggers exit without claiming tasks. Task leases recover claimed URLs after a crash. Start with one Cloud Run task per execution and worker concurrency five. Increase only after measuring queue throughput, site error rates and database connection use. The HTTP crawler validates public destinations in application code. Configure network-level egress restrictions before processing untrusted URL uploads in a production project.

## Schedule queue draining

Create the scheduler identity separately from the worker identity. Grant it permission to invoke only this Cloud Run Job, then use an OAuth token because the target is a Google API endpoint:

```powershell
gcloud iam service-accounts create warpbay-screen-scheduler --display-name "WarpBay screening scheduler"
gcloud run jobs add-iam-policy-binding $Job `
  --region $Region `
  --member "serviceAccount:$SchedulerServiceAccount" `
  --role roles/run.invoker

gcloud scheduler jobs create http $SchedulerJob `
  --location $Region `
  --schedule "* * * * *" `
  --time-zone "Etc/UTC" `
  --uri "https://run.googleapis.com/v2/projects/$Project/locations/$Region/jobs/${Job}:run" `
  --http-method POST `
  --oauth-service-account-email $SchedulerServiceAccount
```

The account running these setup commands needs permission to create the Scheduler job and to act as the scheduler service account. The scheduler account needs `roles/run.invoker` on the worker job; the worker runtime account separately needs access to the database secret. Keep the request body empty. Cloud Scheduler can deliver a trigger more than once, so database claims remain the duplicate-processing guard.

The endpoint format is:

```text
https://run.googleapis.com/v2/projects/PROJECT/locations/REGION/jobs/JOB:run
```

Configure an alert for failed Cloud Run executions and a log-based alert for repeated database connection errors. Inspect execution duration and queue age before increasing the 50-minute run window.

## Verify the hosted path

1. Confirm the Cloud Run Job references the intended image digest, runtime service account, database secret and bounded concurrency.
2. Create a small screening job through the authenticated preview app.
3. Confirm Cloud Scheduler starts a Cloud Run execution and the task moves from queued to running to a completed result.
4. Confirm source pages and result evidence can be read from the app.
5. Stop an execution while it has claimed work. Confirm the database lease expires, a later execution reclaims the task, and only one final result is saved.
6. Pause and cancel a test job, and verify subsequent worker executions respect those states.
7. Stop the laptop worker and confirm new jobs still complete through Cloud Run.

Do not schedule the worker until the staging database, secret access, egress policy, and runtime service account have been reviewed. The current Vercel preview uses a local worker and does not satisfy the hosted-worker checks above.

