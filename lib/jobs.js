// Jobs and the one-URL-one-task queue. Append-only: every state change is a new row, the newest row per (job, url) wins,
// so a duplicate delivery of the same task can never create a second result. Works on Supabase, Sheets (App tabs) and the local test store.
import { tab } from "./store.js";
import { jobScan } from "./jobscan.js";
import { aiExtract, verify } from "./ai.js";
// Free Gemini (existing rate-limited helper). Only used when a key is configured; otherwise rules decide alone.
export const defaultAi = (process.env.GEMINI_API_KEY || process.env.NVIDIA_API_KEY || process.env.AI_COMPAT_KEY) ? async ({ url, text, rule, conditions }) => { const r = await aiExtract(text, url, conditions); if (!r.data) throw new Error(r.skipped || "no answer"); const v = verify(r.data, text); const o = { yes: true, no: false, maybe: null }[v.organiser ?? r.data.organiser]; if (o === undefined) throw new Error("bad"); return { organizer: o, reason: "AI read the page text and answered " + (v.organiser ?? r.data.organiser) + " (keyword rules said " + rule + ")" }; } : undefined;
export const JH = ["job_id", "status", "depth", "conditions", "fields", "total", "name", "at"];
export const TH = ["job_id", "url", "status", "attempts", "result", "error", "at"];
export const MAX_TRIES = 3, STALE_MS = 600000, MAX_URLS = 10000;
// A task is stuck when its newest row has been "running" for more than ten minutes: the worker died,
// or the workflow run was cancelled. It goes back to "queued" and is picked up again.
export const isStuck = (r, t = Date.now()) => r.status === "running" && t - Date.parse(r.at || 0) > STALE_MS;
export async function requeueStuck(id, rows) {
  const list = (rows || (await readJob(id))?.rows || []).filter(r => isStuck(r));
  if (!list.length) return 0;
  await tab.add("App JobTasks", TH, list.map(r => [id, r.url, "queued", r.attempts, "", r.error || "", now()]));
  return list.length;
}
const now = () => new Date().toISOString();
export function normalize(list) {
  const seen = new Set(), out = []; let bad = 0, dup = 0;
  for (let u of list) {
    u = String(u || "").trim().replace(/^<|>$/g, ""); if (!u || /\s/.test(u) || !/\./.test(u)) { bad++; continue; }
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    try { const x = new URL(u); if (/^(localhost|\[.*\]|\d+\.\d+\.\d+\.\d+)$/i.test(x.hostname) || !/\./.test(x.hostname)) { bad++; continue; } const k = x.hostname.replace(/^www\./, "").toLowerCase() + x.pathname.replace(/\/$/, "").toLowerCase(); if (seen.has(k)) { dup++; continue; } seen.add(k); out.push(x.origin + (x.pathname === "/" ? "" : x.pathname) + x.search); } catch { bad++; }
  }
  return { urls: out, bad, dup };
}
export async function createJob({ name, depth, conditions, fields, urls }) {
  const id = "job-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const d = [1, 2, 3].includes(+depth) ? +depth : 1;
  await tab.add("App Jobs", JH, [[id, "created", d, String(conditions || "").slice(0, 2000), JSON.stringify(fields || []), urls.length, String(name || "Untitled job").slice(0, 80), now()]]);
  await addUrls(id, urls); return id;
}
// Hiding adds one more row; nothing is deleted. The job and its results stay in the table.
export async function hideJob(id) { const jobs = await tab.read("App Jobs", JH); const j = jobs.find(x => x[0] === id && x[1] !== "hidden"); if (!j) return false; await tab.add("App Jobs", JH, [[id, "hidden", j[2], j[3], j[4], j[5], j[6], now()]]); return true; }
export async function addUrls(id, urls) { const at = now(); await tab.add("App JobTasks", TH, urls.map(u => [id, u, "queued", 0, "", "", at])); }
export async function listJobs() {
  const [jobs, tasks] = await Promise.all([tab.read("App Jobs", JH), tab.read("App JobTasks", TH)]);
  const by = tally(tasks);
  const hidden = new Set(jobs.filter(j => j[1] === "hidden").map(j => j[0]));
  return jobs.filter(j => j[1] !== "hidden" && !hidden.has(j[0])).map(j => ({ id: j[0], depth: +j[2], name: j[6], total: +j[5] || 0, at: j[7], ...summ(by.get(j[0]) || new Map(), +j[5] || 0) })).reverse();
}
function tally(tasks) { const by = new Map(); for (const t of tasks) { const m = by.get(t[0]) || new Map(); m.set(t[1], t); by.set(t[0], m); } return by; }
function summ(m, total) {
  const c = { queued: 0, running: 0, retry: 0, done: 0, failed: 0, t: 0, f: 0, n: 0 };
  for (const t of m.values()) { c[t[2]] = (c[t[2]] || 0) + 1; if (t[2] === "done") { const r = parse(t[4]); if (r.organizer === true) c.t++; else if (r.organizer === false) c.f++; else c.n++; } }
  const open = c.queued + c.running + c.retry; const seen = m.size;
  return { counts: { organizer: c.t, notOrganizer: c.f, unverified: c.n, failed: c.failed, waiting: open + Math.max(0, total - seen) }, state: open + Math.max(0, total - seen) > 0 ? "running" : c.failed ? "complete with errors" : "complete" };
}
const parse = s => { try { return JSON.parse(s || "{}"); } catch { return {}; } };
export async function readJob(id) {
  const [jobs, tasks] = await Promise.all([tab.read("App Jobs", JH), tab.read("App JobTasks", TH)]);
  const j = jobs.find(x => x[0] === id && x[1] !== "hidden"); if (!j) return null;
  const m = new Map(); for (const t of tasks) if (t[0] === id) m.set(t[1], t);
  const job = { id, depth: +j[2], conditions: j[3], fields: parse(j[4]) || [], name: j[6], total: +j[5] || 0, at: j[7] };
  const rows = [...m.values()].map(t => ({ url: t[1], status: t[2], attempts: +t[3] || 0, error: t[5], at: t[6], ...(t[2] === "done" ? { r: parse(t[4]) } : {}) }));
  return { job, rows, ...summ(m, job.total), m };
}
// Process one slice of the waiting list. slot picks a non-overlapping slice so parallel calls never share a URL.
// Turn one finished job task into a row in the same store the Research list reads.
export const toStoreRow = (url, res, src = "job") => {
  const f = res.fields || {};
  const has = v => (v ? 100 : 0);
  const ev = res.upcoming && res.upcoming.name ? [{ v: res.upcoming.name, src, date: res.upcoming.date || f.event_date || "", venue: "" }] : (f.event ? [{ v: f.event, src, date: f.event_date || "", venue: "" }] : []);
  const filled = [f.email, f.phone, f.address, ev.length ? "x" : ""].filter(Boolean).length;
  return { inputUrl: url, status: "ok", scannedAt: now(), name: f.company || "", url: f.website || url,
    org: res.organizer === true ? "Yes" : res.organizer === false ? "No" : "Maybe", type: "",
    email: { v: f.email || "", c: has(f.email), src }, phone: { v: f.phone || "", c: has(f.phone), src },
    address: { v: f.address || "", c: has(f.address), src }, events: { list: ev, c: ev.length ? 100 : 0 },
    overall: res.score || 0, completeness: Math.round((filled / 4) * 100), description: "", error: "", ai: res.reason || "", assoc: false };
};
export async function runSlice(id, { n = 5, slot = 0, aiFn = defaultAi } = {}) {
  const jr = await readJob(id); if (!jr) return { error: "Job not found" };
  const t0 = Date.now();
  if (jr.rows.some(r => isStuck(r, t0))) await requeueStuck(id, jr.rows);
  const todo = jr.rows.filter(r => r.status === "queued" || r.status === "retry" || isStuck(r, t0));
  const batch = todo.slice(slot * n, slot * n + n);
  if (!batch.length) return { done: 0, remaining: Math.max(0, todo.length - 0) };
  await tab.add("App JobTasks", TH, batch.map(r => [id, r.url, "running", r.attempts, "", "", now()]));
  const out = await Promise.all(batch.map(async r => {
    const res = await Promise.race([jobScan(r.url, { depth: jr.job.depth, conditions: jr.job.conditions, fields: jr.job.fields, aiFn }), new Promise(x => setTimeout(() => x({ failed: true, error: "timed out" }), 40000))]).catch(e => ({ failed: true, error: String(e?.message || e).slice(0, 80) }));
    const tries = r.attempts + (res.failed ? 1 : 0);
    if (res.failed) return [id, r.url, tries >= MAX_TRIES ? "failed" : "retry", tries, "", res.error || "failed", now()];
    let js = JSON.stringify(res); if (js.length > 40000) js = JSON.stringify({ ...res, evidence: { pages: res.evidence.pages.slice(0, 3), external: [] } });
    return [id, r.url, "done", tries, js, "", now()];
  }));
  await tab.add("App JobTasks", TH, out);
  // Publish finished results to the main store, so a job's work shows up in the Research list.
  try {
    const doneRows = out.filter(o => o[2] === "done").map(o => ({ url: o[1], res: parse(o[4]) })).filter(x => x.res && !x.res.failed);
    if (doneRows.length) { const { upsertRows, addInputs } = await import("./store.js"); await addInputs(doneRows.map(x => x.url)).catch(() => {}); await upsertRows(doneRows.map(x => toStoreRow(x.url, x.res))); }
  } catch (e) { console.error("job publish failed", e?.message || e); }
  return { done: out.length, remaining: Math.max(0, todo.length - out.length) };
}
const cell = v => { v = String(v ?? ""); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return v; };
export function exportRows(jr, kind) {
  const fl = jr.job.fields.length ? jr.job.fields : ["company", "website", "email", "phone", "address", "event", "event_date", "domain_match"];
  const done = jr.rows.filter(r => r.status === "done");
  if (kind === "unverified") return { head: ["url", "reason"], rows: done.filter(r => r.r.organizer === null || r.r.organizer === undefined).map(r => [cell(r.url), cell(r.r.reason)]) };
  if (kind === "failed") return { head: ["url", "error", "attempts"], rows: jr.rows.filter(r => r.status === "failed").map(r => [cell(r.url), cell(r.error), r.attempts]) };
  return { head: ["url", ...fl, "reason", "missing_fields"], rows: done.filter(r => r.r.organizer === true).map(r => [cell(r.url), ...fl.map(k => cell(r.r.fields?.[k])), cell(r.r.reason), cell((r.r.missing || []).join("; "))]) };
}
