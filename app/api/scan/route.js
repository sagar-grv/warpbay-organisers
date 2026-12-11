import { logAct } from "../../../lib/activity.js";
import { scanOne } from "../../../lib/scrape.js";
import { readRows, upsertRows, inputUrls, addHistory, getSchedule, DAYS, tab } from "../../../lib/store.js";
import { inFunction, queueScan, queuedBody } from "../../../lib/runner.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const guard = u => Promise.race([scanOne(u), new Promise(r => setTimeout(() => r({ url: u, status: "failed", error: "timeout" }), 45000))]).catch(e => ({ url: u, status: "failed", error: String(e.message || e).slice(0, 80) }));
// Scans the next small batch of unscanned URLs. Called by the Scan button and by the daily cron.
export async function POST(req) {
  // Scraping and headless Chrome do not run inside a Vercel function (fair-use rule);
  // in production the work is handed to the GitHub Actions runner that owns the crawler.
  if (!inFunction()) { const q = await queueScan({ batch: 2, why: "scan" }); return Response.json(queuedBody(q)); }
  const t0 = Date.now(), tm = {}; const n = +(new URL(req.url).searchParams.get("n") || 6);
  try {
    const done = new Set((await readRows()).map(r => r.inputUrl)); tm.read = Date.now() - t0;
    const all = await inputUrls(); tm.urls = Date.now() - t0;
    const retry = new URL(req.url).searchParams.get("retry"); const rescan = new URL(req.url).searchParams.get("rescan"); const failed = new Set((await readRows()).filter(r => r.status !== "ok").map(r => r.inputUrl)); const aiTok = r => String(r.ai || "").split("+"); const stale = new Set((await readRows()).filter(r => !r.ai || aiTok(r).some(t => ["rate-limited", "no key", "ai failed"].includes(t))).map(r => r.inputUrl)); const lim = new Set((await readRows()).filter(r => aiTok(r).includes("rate-limited")).map(r => r.inputUrl)); const failedOrder = (await readRows()).filter(r => r.status !== "ok").sort((x, y) => (x.scannedAt || "").localeCompare(y.scannedAt || "")).map(r => r.inputUrl).filter(u => all.includes(u)); let todo = (rescan ? [...all.filter(u => stale.has(u) && !lim.has(u)), ...all.filter(u => lim.has(u))] : retry ? failedOrder : all).filter(u => rescan ? true : retry ? failed.has(u) : !done.has(u)).slice(+(new URL(req.url).searchParams.get("skip") || 0), +(new URL(req.url).searchParams.get("skip") || 0) + n);
    const oneU = new URL(req.url).searchParams.get("one"); if (oneU && all.includes(oneU)) todo = [oneU];
    const spx = new URL(req.url).searchParams; const refresh = spx.get("refresh"), cronRun = spx.get("cron"); let staleN = 0;
    if (refresh || cronRun) {
      const sch = await getSchedule(); const d = DAYS[sch.every] || (refresh ? 1 : 0); const cur = await readRows(); const unscanned = all.filter(u => !done.has(u));
      const stale = d ? cur.filter(r => all.includes(r.inputUrl) && (!r.scannedAt || Date.parse(r.scannedAt) < Date.now() - d * 864e5)).sort((a, b) => (a.scannedAt || "").localeCompare(b.scannedAt || "")).map(r => r.inputUrl) : [];
      staleN = stale.length; todo = (cronRun && unscanned.length ? unscanned : stale).slice(0, n);
    }
    const res = await Promise.all(todo.map(async u => { const x = { inputUrl: u, ...(await guard(u)) }; if (x.status !== "ok" && !x.ai) x.ai = "n/a"; return x; })); tm.scan = Date.now() - t0;
    const prev = new Map((await readRows()).map(r => [r.inputUrl, r])); const hist = [], at = new Date().toISOString(); const ev = r => (r.events?.list || []).map(e => e.v).join(" | ");
    for (const r of res) { const o = prev.get(r.inputUrl); if (!o || o.status !== "ok" || r.status !== "ok") continue; for (const f of ["email", "address", "phone"]) if ((o[f]?.v || "") !== (r[f]?.v || "")) hist.push({ at, u: r.inputUrl, f, o: o[f]?.v || "", n: r[f]?.v || "" }); if (o.org !== r.org) hist.push({ at, u: r.inputUrl, f: "org", o: o.org, n: r.org }); if (ev(o) !== ev(r)) hist.push({ at, u: r.inputUrl, f: "events", o: ev(o).slice(0, 200), n: ev(r).slice(0, 200) }); }
    const keep = res.filter(x => !(x.status !== "ok" && prev.get(x.inputUrl)?.status === "ok")); await upsertRows(keep); await addHistory(hist).catch(() => {}); tm.write = Date.now() - t0;
    // Exhibitor lists found during this scan, keyed to the organiser's current edition (latest per event+company wins at read time).
    const prow = []; const pat = new Date().toISOString();
    for (const x of keep) {
      if (x.status !== "ok" || !(x.exhibitors || []).length) continue;
      const evs = x.events?.list || []; const dated = evs.filter(e => e.date).sort((a, b) => String(a.date).localeCompare(String(b.date)));
      const evName = (dated[0] || evs[0] || {}).v || ""; if (!evName) continue;
      const key = x.inputUrl + "|" + evName + "|" + (dated[0]?.date || "");
      for (const c of x.exhibitors) prow.push([key, c, "exhibitor", "exhibitor-list", pat]);
    }
    const QH = ["url", "verdict", "why", "yes", "no", "domain", "upcoming", "upcoming_page", "detail", "at"];
    const qrows = keep.filter(x => x.status === "ok" && x.qual).map(x => { const q = x.qual; return [x.inputUrl, q.verdict, q.why, q.yes, q.no, q.domain.label, q.upcomingEvent ? "yes" : "no", q.upcomingPage || "", JSON.stringify({ yesHits: q.yesHits, noHits: q.noHits, pages: q.pages, eventPages: q.eventPages, events: q.events, domain: q.domain, score: q.score, scoreParts: q.scoreParts, irrelevant: q.irrelevant, similar: q.similar, meta: q.meta, pageEvents: q.pageEvents, boothShows: q.boothShows, crawl: x.crawl }).slice(0, 40000), pat]; });
    if (qrows.length) await Promise.resolve().then(() => tab.add("App Qualify", QH, qrows)).catch(e => console.error("qualify write failed", e?.message));
    if (prow.length) await Promise.resolve().then(() => tab.add("App Participants", ["event_key", "company", "role", "source", "at"], prow)).catch(e => console.error("participants write failed", e?.message));
    if (res.length) await logAct(req, { action: "run", area: "scan", target: res.length + " sites", detail: `${res.filter(x => x.status === "ok").length} read ok, ${res.filter(x => x.status !== "ok").length} failed` + (cronRun ? " (automatic run)" : refresh ? " (refresh)" : retry ? " (retry failed)" : rescan ? " (re-check)" : "") + " | " + res.slice(0, 3).map(x => x.inputUrl).join(", ") });
    return Response.json({ scanned: res.length, results: res.map(x => ({ u: x.inputUrl, ok: x.status === "ok", error: x.error || "" })), remaining: oneU ? 0 : refresh ? Math.max(0, staleN - res.length) : rescan ? Math.max(0, stale.size - res.length) : retry ? Math.max(0, failed.size - res.length) : Math.max(0, all.length - done.size - res.length), tm });
  } catch (e) {
    return Response.json({ error: String(e.message || e).slice(0, 300), tm }, { status: 500 });
  }
}
export const GET = POST;
