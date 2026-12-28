// Production verification: creates an admin-visible benchmark job through the
// live app API (cron-secret system access), waits for the llm-worker, then
// downloads the ranked export and prints evidence counts. Site list comes
// from BENCHMARK_SITES env (comma/newline separated) so no client list is
// committed to this public repo. Falls back to verifying the latest job.
const base = process.env.APP_BASE || "https://warpbay-organisers.vercel.app";
const secret = process.env.APP_CRON_SECRET;
if (!secret) throw Error("APP_CRON_SECRET required");
const h = { authorization: "Bearer " + secret, "content-type": "application/json", origin: base };
const get = async (path, options = {}) => {
  const r = await fetch(base + path, { ...options, headers: { ...h, ...options.headers }, signal: AbortSignal.timeout(60000) });
  const text = await r.text();
  if (!r.ok) throw Error("API " + r.status + " at " + path.split("?")[0] + ": " + text.slice(0, 200));
  return text;
};
const getJson = async (path, options) => JSON.parse(await get(path, options));

const sites = String(process.env.BENCHMARK_SITES || "").split(/[\s,]+/).filter(Boolean);
let id = process.env.JOB_ID || "";
if (sites.length) {
  const name = process.env.JOB_NAME || "Meta benchmark verification " + new Date().toISOString().slice(0, 10);
  const created = await getJson("/api/jobs", { method: "POST", body: JSON.stringify({ name, urls: sites, depth: 2, mode: "hybrid", fields: [], conditions: "", reuseRecent: false }) });
  if (!created.jobId) throw Error("No job created: " + JSON.stringify(created).slice(0, 200));
  id = created.jobId;
  console.log("Created admin-visible job", id, name, "added", created.added, "dispatch", JSON.stringify(created.dispatch));
} else if (!id) {
  const list = await getJson("/api/jobs");
  const job = (list.jobs || []).find(j => !/smoke/i.test(j.name || ""));
  if (!job) throw Error("No existing job to verify");
  id = job.id;
  console.log("Verifying latest job", id, job.name);
}
let detail;
for (let i = 0; i < 90; i++) {
  detail = await getJson("/api/jobs?id=" + encodeURIComponent(id) + "&view=results&resultPage=0");
  console.log("counts", JSON.stringify(detail.counts), "state", detail.state);
  if (!detail.counts?.waiting) break;
  await new Promise(r => setTimeout(r, 20000));
}
const csv = await get("/api/jobs?id=" + encodeURIComponent(id) + "&export=ranked&format=csv&part=0");
const lines = csv.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
const header = lines[0];
console.log("RANKED HEADER:", header);
console.log("RANKED ROWS:", lines.length - 1);
const errorStrings = (csv.match(/LLM extraction failed|provider returned no JSON|invalid extraction/gi) || []).length;
console.log("ERROR STRINGS IN EXPORT:", errorStrings);
console.log("NEEDS REVIEW (counts.unverified):", detail.counts?.unverified);
console.log("FAILED:", detail.counts?.failed, "CONFIRMED:", detail.counts?.organizer, "NOT ORGANISER:", detail.counts?.notOrganizer);
console.log("TOP ROWS:\n" + lines.slice(0, 6).join("\n").slice(0, 2000));
if (!header.includes("Website") || !header.includes("Score") || errorStrings) process.exitCode = 1;
