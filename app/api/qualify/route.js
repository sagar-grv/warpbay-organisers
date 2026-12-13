import { readRows, tab } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
const QH = ["url", "verdict", "why", "yes", "no", "domain", "upcoming", "upcoming_page", "detail", "at"];
// Latest qualification per organiser, newest 100 (the PDF's "validate the 100 most recently scraped" step).
import { scanOne } from "../../../lib/scrape.js";
import { inFunction, queueScan, queuedBody } from "../../../lib/runner.js";
import { guard } from "../../../lib/mutate.js";
import { logAct } from "../../../lib/activity.js";
export const maxDuration = 60;
// Qualification queue: takes the next N already-scanned organisers that have no qualification yet, re-reads each site and
// writes ONLY to the qualify tab. Organiser rows are never changed. Safe to press repeatedly.
export async function POST(req) {
  const bad = await guard(req); if (bad) return bad;
  // Scraping and headless Chrome do not run inside a Vercel function (fair-use rule);
  // in production the work is handed to the GitHub Actions runner that owns the crawler.
  if (!inFunction()) { const q = await queueScan({ batch: 2, why: "qualify" }); return Response.json(queuedBody(q)); }
  const sp = new URL(req.url).searchParams; const n = Math.min(8, +(sp.get("n") || 5)); const slot = Math.max(0, Math.min(19, +(sp.get("slot") || 0)));
  try {
    const [raw, q] = await Promise.all([readRows(), Promise.resolve().then(() => tab.read("App Qualify", QH)).catch(() => [])]);
    const have = new Set(q.map(a => a[0]));
    const todo = raw.filter(r => r.status === "ok" && !have.has(r.inputUrl));
    // A batch of 50 is sent as 10 parallel calls of 5. Each call takes its own slice (slot) of the waiting list so none overlap.
    const batch = todo.slice(slot * n, slot * n + n);
    const res = await Promise.all(batch.map(r => Promise.race([scanOne(r.inputUrl, { exhibitors: false, ai: false }), new Promise(x => setTimeout(() => x({ status: "failed" }), 40000))]).catch(() => ({ status: "failed" })).then(x => ({ u: r.inputUrl, x }))));
    const at = new Date().toISOString();
    // A site that cannot be read gets a "Needs review" row so the queue moves on instead of retrying forever.
    const rows = res.map(({ u, x }) => { const z = x.qual; return z ? [u, z.verdict, z.why, z.yes, z.no, z.domain.label, z.upcomingEvent ? "yes" : "no", z.upcomingPage || "", JSON.stringify({ yesHits: z.yesHits, noHits: z.noHits, pages: z.pages, eventPages: z.eventPages, events: z.events, domain: z.domain, score: z.score, scoreParts: z.scoreParts, irrelevant: z.irrelevant, similar: z.similar, meta: z.meta, pageEvents: z.pageEvents, boothShows: z.boothShows, crawl: x.crawl }).slice(0, 40000), at] : [u, "Needs review", "Site could not be read this time", 0, 0, "No footer email found", "no", "", "{}", at]; });
    if (rows.length) await tab.add("App Qualify", QH, rows);
    if (rows.length) await logAct(req, { action: "run", area: "qualify", target: rows.length + " sites", detail: "qualification queue, " + rows.filter(r => r[1] !== "Needs review").length + " qualified" });
    return Response.json({ done: rows.length, remaining: Math.max(0, todo.length - rows.length), total: raw.filter(r => r.status === "ok").length });
  } catch (e) { return Response.json({ error: "Qualification run failed. Try again." }, { status: 500 }); }
}
export async function GET() {
  const [raw, q] = await Promise.all([readRows(), Promise.resolve().then(() => tab.read("App Qualify", QH)).catch(() => [])]);
  const name = new Map(raw.map(r => [r.inputUrl, r.name || r.inputUrl]));
  const seen = new Set(), out = [];
  for (const a of [...q].reverse()) {
    if (seen.has(a[0])) continue; seen.add(a[0]);
    let d = {}; try { d = JSON.parse(a[8] || "{}"); } catch {}
    out.push({ url: a[0], name: name.get(a[0]) || a[0], verdict: a[1], why: a[2], yes: +a[3] || 0, no: +a[4] || 0, domain: a[5], upcoming: a[6] === "yes", upcomingPage: a[7], at: a[9], yesHits: (d.yesHits || []).slice(0, 12), noHits: d.noHits || {}, eventPages: d.eventPages || [], events: d.events || [], pageCount: (d.pages || []).length, score: d.score ?? null, scoreParts: d.scoreParts || null, irrelevant: !!d.irrelevant, similar: d.similar || null, meta: d.meta || null, boothShows: d.boothShows || [] });
    if (out.length >= 100) break;
  }
  const c = { Irrelevant: out.filter(o => o.irrelevant).length }; for (const o of out) c[o.verdict] = (c[o.verdict] || 0) + 1;
  const pending = Math.max(0, raw.filter(r => r.status === "ok").length - new Set(q.map(a => a[0])).size);
  return Response.json({ rows: out, counts: c, pending, total: raw.filter(r => r.status === "ok").length });
}
