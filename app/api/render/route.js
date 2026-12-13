import { scanOne } from "../../../lib/scrape.js";
import { openBrowser, renderGet } from "../../../lib/render.js";
import { readRows, upsertRows, inputUrls } from "../../../lib/store.js";
import { inFunction, queueScan, queuedBody } from "../../../lib/runner.js";
import { guard } from "../../../lib/mutate.js";
import { logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const SKIP = /ENOTFOUND|HTTP 40[134]|HTTP 410|robots/i;
// Re-tries sites that failed or came back empty, using a real headless browser. Skips dead domains, blocked (401/403) and robots-disallowed sites.
export async function POST(req) {
  const bad = await guard(req); if (bad) return bad;
  // Scraping and headless Chrome do not run inside a Vercel function (fair-use rule);
  // in production the work is handed to the GitHub Actions runner that owns the crawler.
  if (!inFunction()) { const q = await queueScan({ batch: 2, why: "render" }); return Response.json(queuedBody(q)); }
  const n = +(new URL(req.url).searchParams.get("n") || 3); const t0 = Date.now();
  let browser;
  try {
    const rows = await readRows(); const all = new Set(await inputUrls());
    const empty = r => r.status === "ok" && !r.email?.v && !r.address?.v && !(r.events?.list || []).length;
    const todo = rows.filter(r => all.has(r.inputUrl) && !String(r.ai || "").includes("js") && ((r.status !== "ok" && !SKIP.test(r.error || "")) || empty(r)));
    const batch = todo.slice(0, n); if (!batch.length) return Response.json({ scanned: 0, remaining: 0 });
    browser = await openBrowser(); const g = renderGet(browser);
    const res = [];
    for (const r of batch) {
      if (Date.now() - t0 > 42000) break;
      const x = { inputUrl: r.inputUrl, ...(await scanOne(r.inputUrl, { get: g }).catch(e => ({ url: r.inputUrl, status: "failed", error: String(e.message).slice(0, 60) }))) };
      if (x.status === "ok") x.ai = (x.ai || "") + "+js"; else { x.ai = "js-failed"; x.error = "tried browser: " + (x.error || "failed"); }
      res.push(x);
    }
    // A good row that fails in the browser keeps its old data, but the "js-failed" marker is saved so it is not retried forever.
    const prevBy = new Map(rows.map(r => [r.inputUrl, r]));
    const up = res.map(x => {
      if (x.status === "ok") return x;
      const p = prevBy.get(x.inputUrl);
      if (!p || p.status !== "ok") return x;
      const ai = String(p.ai || "");
      return { ...p, ai: ai.includes("js") ? ai : (ai ? ai + "+js-failed" : "js-failed") };
    });
    await upsertRows(up);
    if (res.length) await logAct(req, { action: "run", area: "render", target: res.length + " sites", detail: "browser retry, " + res.filter(x => x.status === "ok").length + " read ok" });
    return Response.json({ scanned: res.length, remaining: Math.max(0, todo.length - res.length), got: res.map(x => x.status + ":" + (x.overall || 0)), ms: Date.now() - t0 });
  } catch (e) { return Response.json({ error: String(e.message || e).slice(0, 300) }, { status: 500 }); }
  finally { await browser?.close().catch(() => {}); }
}
