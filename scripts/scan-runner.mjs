// Off-Vercel scan runner: the only place the crawler runs (Vercel's fair-use rules ban crawlers on
// every plan). With JOB_ID it works through exactly that job's queued URLs, one URL per task, and
// stops when the job has no queued work left. With no job id it scans the general queue as before.
import { inputUrls, readRows, upsertRows, addInputs, tab } from "../lib/store.js";
import { jobScan } from "../lib/jobscan.js";
import { readJob, requeueStuck, isStuck, toStoreRow, TH, MAX_TRIES } from "../lib/jobs.js";

const JOB = String(process.env.JOB_ID || "").trim();
const BATCH = Math.max(1, Math.min(50, +(process.env.BATCH || 5)));
const DEPTH = Math.max(1, Math.min(3, +(process.env.DEPTH || 1)));
// The workflow is capped at 45 minutes; leave room to write the last batch and exit cleanly.
const RUN_MS = Math.max(1, Math.min(40, +(process.env.RUN_MINUTES || 38))) * 60000;
const SITE_MS = 45000;
const now = () => new Date().toISOString();
// Postgres returns a timestamptz as "2026-12-12T20:18:16.477+00:00" while we write "...Z", so the
// claim is checked by parsed time, never by string equality.
const sameClaim = (a, b) => Date.parse(a) === Date.parse(b);
const parse = s => { try { return JSON.parse(s || "{}"); } catch { return {}; } };

// One URL, one task, with the same 45 second cap the app used in a function.
const scanUrl = (url, opts) => Promise.race([
  jobScan(url, opts).catch(e => ({ failed: true, error: String(e?.message || e).slice(0, 120) })),
  new Promise(r => setTimeout(() => r({ failed: true, error: "timeout" }), SITE_MS)),
]);

const failedRow = (id, url, res, attempts) => [id, url, attempts >= MAX_TRIES ? "failed" : "retry", attempts, "", res.error || "failed", now()];
const doneRow = (id, url, res, attempts) => {
  let js = JSON.stringify(res);
  if (js.length > 40000) js = JSON.stringify({ ...res, evidence: { pages: (res.evidence?.pages || []).slice(0, 3), external: [] } });
  return [id, url, "done", attempts, js, "", now()];
};

// A job's finished tasks also land in the list the Research screen reads, so job work is never invisible.
const publish = async out => {
  const done = out.filter(o => o[2] === "done").map(o => ({ url: o[1], res: parse(o[4]) })).filter(x => x.res && !x.res.failed);
  if (!done.length) return;
  try {
    await addInputs(done.map(x => x.url));
    await upsertRows(done.map(x => toStoreRow(x.url, x.res)));
  } catch (e) { console.error("publish to the research list failed:", e?.message || e); }
};

async function runJob(id) {
  const t0 = Date.now();
  let processed = 0, failed = 0;
  for (;;) {
    if (Date.now() - t0 > RUN_MS) { console.log("time budget reached; the next run picks up the rest"); break; }
    const jr = await readJob(id);
    if (!jr) { console.log("job not found:", id); return { processed, failed }; }
    // Anything left "running" by a worker that died goes back to the queue first.
    const back = await requeueStuck(id, jr.rows);
    if (back) console.log("requeued", back, "task(s) that had been running for over 10 minutes");
    const todo = jr.rows.filter(r => r.status === "queued" || r.status === "retry" || isStuck(r)).slice(0, BATCH);
    if (!todo.length) { console.log("no queued work left for", id); break; }
    // Claim by appending a "running" row per URL, then read again and keep only the URLs whose newest
    // row is the one this run just wrote, so two workers can never process the same URL.
    const at = now();
    await tab.add("App JobTasks", TH, todo.map(r => [id, r.url, "running", r.attempts, "", "", at]));
    const after = await readJob(id);
    const newest = new Map((after?.rows || []).map(r => [r.url, r]));
    const batch = todo.filter(r => { const n = newest.get(r.url); return n && n.status === "running" && sameClaim(n.at, at); });
    if (!batch.length) { console.log("another worker claimed this batch; looking again"); continue; }
    const out = [];
    for (const r of batch) {
      const res = await scanUrl(r.url, { depth: jr.job.depth, conditions: jr.job.conditions, fields: jr.job.fields });
      const attempts = (+r.attempts || 0) + (res.failed ? 1 : 0);
      if (res.failed) { failed++; out.push(failedRow(id, r.url, res, attempts)); console.log("failed", r.url, res.error); }
      else { processed++; out.push(doneRow(id, r.url, res, attempts)); console.log("ok", r.url, res.organizer, res.score); }
    }
    await tab.add("App JobTasks", TH, out);
    await publish(out);
    console.log("batch", batch.length, "written;", processed, "done and", failed, "failed so far");
  }
  return { processed, failed };
}

async function runGeneral() {
  const rows = await readRows();
  const done = new Set(rows.map(r => r.inputUrl));
  const all = await inputUrls();
  const todo = all.filter(u => !done.has(u)).slice(0, BATCH);
  console.log("queued", all.length, "unscanned", all.filter(u => !done.has(u)).length, "this batch", todo.length);
  if (!todo.length) return;
  const out = [];
  for (const u of todo) {
    const res = await scanUrl(u, { depth: DEPTH, conditions: "", fields: [] });
    if (res.failed) {
      out.push({ inputUrl: u, status: "failed", scannedAt: now(), name: "", url: u, org: "", type: "", email: { v: "", c: 0, src: "" }, phone: { v: "", c: 0, src: "" }, address: { v: "", c: 0, src: "" }, events: { list: [], c: 0 }, overall: 0, completeness: 0, description: "", error: res.error || "failed", ai: "", assoc: false });
      console.log("failed", u, res.error);
    } else {
      out.push(toStoreRow(u, res, "cron"));
      console.log("ok", u, res.organizer, res.score);
    }
  }
  await addInputs(todo);
  await upsertRows(out);
  console.log("wrote", out.length, "rows");
}

const main = async () => {
  if (JOB) {
    console.log("job mode:", JOB, "batch", BATCH);
    const r = await runJob(JOB);
    console.log("finished:", JSON.stringify(r));
  } else {
    await runGeneral();
  }
};
main().catch(e => { console.error("runner error", e); process.exit(1); });
