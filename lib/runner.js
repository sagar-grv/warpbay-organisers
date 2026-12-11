// Runner bridge. Scraping must not run inside a Vercel function: Vercel's fair-use policy bans
// crawlers on every plan, and the paused team was blocked for exactly that. In production the
// buttons hand the work to the GitHub Actions workflow that owns the crawler; locally the
// in-function path still runs so development and tests behave the same as before.
const REPO = process.env.GITHUB_REPO || "sagar-grv/warpbay-organisers";
const WORKFLOW = process.env.GITHUB_WORKFLOW_FILE || "scan.yml";

export const inFunction = () => process.env.VERCEL !== "1";

export async function queueScan({ batch = 5, depth = 1, why = "button" } = {}) {
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return { queued: false, error: "runner token is not configured", why };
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
  message: q.queued
    ? "Queued on the GitHub runner. The crawler runs there, not on Vercel, so the results land in the list in a minute or two."
    : `Could not reach the runner: ${q.error || "unknown error"}`,
  ...extra,
});
