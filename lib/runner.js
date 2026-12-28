// Runner bridge. Scraping must not run inside a Vercel function: Vercel's fair-use policy bans
// crawlers on every plan, and the paused team was blocked for exactly that. In production the
// buttons hand the work to the GitHub Actions workflow that owns the crawler; locally the
// in-function path still runs so development and tests behave the same as before.
const REPO = process.env.GITHUB_REPO || "sagar-grv/warpbay-organisers";
const WORKFLOW = process.env.GITHUB_WORKFLOW_FILE || "llm-worker.yml";
const LEGACY_WORKFLOW = "legacy-scan.yml";

export const inFunction = () => process.env.VERCEL !== "1";

// Production always runs the workflow from main. A preview deployment runs it from its own branch,
// so the change being tested is the change that runs.
const ref = () => (process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF)
  ? process.env.VERCEL_GIT_COMMIT_REF
  : (process.env.GITHUB_REF_NAME || "main");

// One scan at a time. A tester pressing Scan repeatedly should not stack runs that the
// workflow's own concurrency group then cancels, which reads as broken even though it is not.
async function alreadyRunning(token, workflow) {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?per_page=20`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "warpbay-app" },
    });
    if (!r.ok) return false;
    const j = await r.json();
    const live = ["queued", "in_progress", "requested", "waiting", "pending"];
    return (j.workflow_runs || []).some(x => ((x.path || "").endsWith("/"+workflow) || x.name === (workflow===LEGACY_WORKFLOW?"legacy scan":"scan")) && live.includes(x.status));
  } catch { return false; }
}

// Screening jobs use the dedicated lease-based worker. Old endpoints retain their legacy worker.
export async function queueScan({ batch = 5, depth = 1, why = "button", jobId = "", forceDispatch = false } = {}) {
  if (jobId && !forceDispatch && process.env.SCREEN_EXTERNAL_WORKER === "1") return {queued:true,runner:"external-worker",jobId,why};
  if(!jobId&&process.env.VERCEL==="1")return {queued:false,error:"Legacy background crawling is paused to preserve the free resource budget",why};
  const workflow=jobId?WORKFLOW:LEGACY_WORKFLOW;
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return { queued: false, error: "runner token is not configured", why };
  if(forceDispatch && await alreadyRunning(token,workflow))return {queued:true,skipped:true,why,jobId,runner:`${REPO} ${workflow}`};
  // Legacy general scans join an in-flight run. Production screening drains the entire ready queue,
  // so a later dispatch or scheduled recovery also picks up jobs from superseded pending runs.
  if (!jobId && (await alreadyRunning(token,workflow))) return { queued: true, skipped: true, why, runner: `${REPO} ${workflow}` };
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${workflow}/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "warpbay-app" },
      body: JSON.stringify({ ref: ref(), inputs: workflow === "llm-worker.yml"
        ? { batch: String(Math.max(1, Math.min(20, batch))), job: String(jobId || "") }
        : { batch: String(Math.max(1, Math.min(50, batch))), depth: String(Math.max(1, Math.min(3, depth))), job: String(jobId || "") } }),
    });
    if (r.status !== 204) {
      const text = (await r.text()).slice(0, 160);
      return { queued: false, error: `runner answered ${r.status}: ${text}`, why };
    }
    return { queued: true, why, jobId: jobId || "", runner: `${REPO} ${workflow}` };
  } catch (e) {
    return { queued: false, error: String(e.message || e).slice(0, 160), why };
  }
}

// Shape the UI already understands, with the queued flag and a human sentence on top.
export const queuedBody = (q, extra = {}) => ({
  ok: !!q.queued,
  queued: !!q.queued,
  runner: "github-actions",
  scanned: 0, done: 0, remaining: 0, results: [],
  skipped: !!q.skipped,
  jobId: q.jobId || extra.jobId || "",
  message: q.queued
    ? (q.jobId
        ? "Queued on the GitHub runner for this job. Every website in the job is crawled there, not on Vercel, and the counts on this screen move as each one finishes."
        : q.skipped
          ? "A scan is already running on the GitHub runner. This press joined that one, so no second run was queued."
          : "Queued on the GitHub runner. The crawler runs there, not on Vercel, so the results land in the list in a minute or two.")
    : `Could not reach the runner: ${q.error || "unknown error"}`,
  ...extra,
});
