// Runner bridge. Scraping must not run inside a Vercel function: Vercel's fair-use policy bans
// crawlers on every plan, and the paused team was blocked for exactly that. In production the
// buttons hand the work to the GitHub Actions workflow that owns the crawler; locally the
// in-function path still runs so development and tests behave the same as before.
const REPO = process.env.GITHUB_REPO || "sagar-grv/warpbay-organisers";
const WORKFLOW = process.env.GITHUB_WORKFLOW_FILE || "scan.yml";

export const inFunction = () => process.env.VERCEL !== "1";

// One scan at a time. A tester pressing Scan repeatedly should not stack runs that the
// workflow's own concurrency group then cancels, which reads as broken even though it is not.
async function alreadyRunning(token) {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/runs?per_page=20`, {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "warpbay-app" },
    });
    if (!r.ok) return false;
    const j = await r.json();
    const live = ["queued", "in_progress", "requested", "waiting", "pending"];
    return (j.workflow_runs || []).some(x => (x.name === "scan" || (x.path || "").endsWith(WORKFLOW)) && live.includes(x.status));
  } catch { return false; }
}

export async function queueScan({ batch = 5, depth = 1, why = "button" } = {}) {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return { queued: false, error: "runner token is not configured", why };
  if (await alreadyRunning(token)) return { queued: true, skipped: true, why, runner: `${REPO} ${WORKFLOW}` };
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "content-type": "application/json", "user-agent": "warpbay-app" },
      body: JSON.stringify({ ref: process.env.GITHUB_REF_NAME || "main", inputs: { batch: String(Math.max(1, Math.min(50, batch))), depth: String(Math.max(1, Math.min(3, depth))) } }),
    });
    if (r.status !== 204) {
      const text = (await r.text()).slice(0, 160);
      return { queued: false, error: `runner answered ${r.status}: ${text}`, why };
    }
    return { queued: true, why, runner: `${REPO} ${WORKFLOW}` };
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
  message: q.queued
    ? (q.skipped
        ? "A scan is already running on the GitHub runner. This press joined that one, so no second run was queued."
        : "Queued on the GitHub runner. The crawler runs there, not on Vercel, so the results land in the list in a minute or two.")
    : `Could not reach the runner: ${q.error || "unknown error"}`,
  ...extra,
});
