import { readRows, tab } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
const QH = ["url", "verdict", "why", "yes", "no", "domain", "upcoming", "upcoming_page", "detail", "at"];
// Latest qualification per organiser, newest 100 (the PDF's "validate the 100 most recently scraped" step).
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
  return Response.json({ rows: out, counts: c });
}
