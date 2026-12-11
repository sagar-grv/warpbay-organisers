// Off-Vercel scan runner: crawl a small batch of queued URLs and write the results into the
// same store the app reads. Runs on a GitHub Actions runner, so no scraper work touches Vercel.
import { inputUrls, readRows, upsertRows, addInputs } from "../lib/store.js";
import { jobScan } from "../lib/jobscan.js";

const BATCH = Math.max(1, Math.min(50, +(process.env.BATCH || 5)));
const DEPTH = Math.max(1, Math.min(3, +(process.env.DEPTH || 1)));
const now = () => new Date().toISOString();

const toRow = (url, res) => {
  const f = res.fields || {};
  const has = v => (v ? 100 : 0);
  const ev = res.upcoming && res.upcoming.name ? [{ v: res.upcoming.name, src: "cron", date: res.upcoming.date || f.event_date || "", venue: "" }] : (f.event ? [{ v: f.event, src: "cron", date: f.event_date || "", venue: "" }] : []);
  const filled = [f.email, f.phone, f.address, ev.length ? "x" : ""].filter(Boolean).length;
  return { inputUrl: url, status: "ok", scannedAt: now(), name: f.company || "", url: f.website || url,
    org: res.organizer === true ? "Yes" : res.organizer === false ? "No" : "Maybe", type: "",
    email: { v: f.email || "", c: has(f.email), src: "cron" }, phone: { v: f.phone || "", c: has(f.phone), src: "cron" },
    address: { v: f.address || "", c: has(f.address), src: "cron" }, events: { list: ev, c: ev.length ? 100 : 0 },
    overall: res.score || 0, completeness: Math.round((filled / 4) * 100), description: "", error: "", ai: res.reason || "", assoc: false };
};

const run = async () => {
  const rows = await readRows();
  const done = new Set(rows.map(r => r.inputUrl));
  const all = await inputUrls();
  const todo = all.filter(u => !done.has(u)).slice(0, BATCH);
  console.log("queued", all.length, "unscanned", all.filter(u => !done.has(u)).length, "this batch", todo.length);
  if (!todo.length) return;
  const out = [];
  for (const u of todo) {
    const res = await Promise.race([
      jobScan(u, { depth: DEPTH, conditions: "", fields: [] }).catch(e => ({ failed: true, error: String(e?.message || e).slice(0, 120) })),
      new Promise(r => setTimeout(() => r({ failed: true, error: "timeout" }), 45000)),
    ]);
    if (res.failed) { out.push({ inputUrl: u, status: "failed", scannedAt: now(), name: "", url: u, org: "", type: "", email: { v: "", c: 0, src: "" }, phone: { v: "", c: 0, src: "" }, address: { v: "", c: 0, src: "" }, events: { list: [], c: 0 }, overall: 0, completeness: 0, description: "", error: res.error || "failed", ai: "", assoc: false }); console.log("failed", u, res.error); }
    else { out.push(toRow(u, res)); console.log("ok", u, res.organizer, res.score); }
  }
  await addInputs(todo);
  await upsertRows(out);
  console.log("wrote", out.length, "rows");
};
run().catch(e => { console.error("runner error", e); process.exit(1); });
