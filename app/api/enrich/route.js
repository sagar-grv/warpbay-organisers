import { logAct } from "../../../lib/activity.js";
import { scanOne } from "../../../lib/scrape.js";
import { readRawRows, readEdits, applyEdits, upsertRows } from "../../../lib/store.js";
import { inFunction, queueScan, queuedBody } from "../../../lib/runner.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const guard = (u, o) => Promise.race([scanOne(u, { deep: true, ...o }), new Promise(r => setTimeout(() => r({ url: u, status: "failed", error: "timeout" }), 45000))]).catch(e => ({ url: u, status: "failed", error: String(e.message || e).slice(0, 80) }));
const needs = r => r.status === "ok" && (!r.email?.v || !r.address?.v || !r.phone?.v);
// Auto-pilot "fill the gaps": follows connected pages of organisers that have a missing field and fills ONLY empty fields.
// It never overwrites a value that is already there, and a failed attempt changes nothing except the "deep" marker.
export async function POST(req) {
  // Scraping and headless Chrome do not run inside a Vercel function (fair-use rule);
  // in production the work is handed to the GitHub Actions runner that owns the crawler.
  if (!inFunction()) { const q = await queueScan({ batch: 2, why: "enrich" }); return Response.json(queuedBody(q)); }
  try {
    const sp = new URL(req.url).searchParams; const n = Math.min(8, +(sp.get("n") || 4));
    // Decide what needs filling from the edited view, but always write back the raw row so merged/edited data is never persisted by auto-pilot.
    const raw = await readRawRows(); const ed = await readEdits(); const byUrl = new Map(raw.map(r => [r.inputUrl, r])); const rows = raw.map(r => applyEdits(r, ed));
    const o = { links: sp.get("links") !== "0", pdf: sp.get("pdf") !== "0", img: sp.get("img") !== "0", yt: sp.get("yt") !== "0" }; const mark = sp.has("links") ? "d" + [o.links, o.pdf, o.img, o.yt].map(x => +x).join("") : "deep2";
    const todo = rows.filter(r => needs(r) && !(r.ai || "").split("+").includes(mark));
    const batch = todo.slice(0, n);
    const res = await Promise.all(batch.map(async r => ({ r, x: await guard(r.inputUrl, o) })));
    const out = [], filled = [];
    for (const { r, x } of res) {
      const base = byUrl.get(r.inputUrl) || r;
      const m = { ...base };
      if (x.status === "ok") {
        // Mark the attempt complete only when the scan actually worked, so a failed run is retried later.
        m.ai = ((base.ai || "").split("+").filter(t => t && (mark === "deep2" ? !/^deep2?$/.test(t) : t !== mark)).join("+") + "+" + mark).replace(/^\+/, "");
        const got = [];
        for (const f of ["email", "phone", "address"]) if (!m[f]?.v && x[f]?.v) { m[f] = x[f]; got.push(f); }
        if (!(m.events?.list || []).length && (x.events?.list || []).length) { m.events = x.events; got.push("events"); }
        if (got.length) {
          const have = [m.email?.c, m.address?.c, m.events?.c, m.phone?.c].filter(Boolean);
          m.overall = have.length ? Math.round(have.reduce((a, b) => a + b, 0) / have.length) : 0; m.completeness = have.length * 25;
          filled.push({ u: r.inputUrl, name: r.name, got, pages: x.pages || 1, via: [...new Set(["email", "phone", "address"].filter(f => got.includes(f)).map(f => x[f]?.src))].join(",") });
        }
      }
      out.push(m);
    }
    if (out.length) await upsertRows(out);
    if (batch.length) await logAct(req, { action: "run", area: "auto-pilot", target: batch.length + " sites", detail: "filled gaps: " + (Array.isArray(filled) ? filled.length : "") + " organisers updated" });
    return Response.json({ scanned: batch.length, filled, remaining: Math.max(0, todo.length - batch.length) });
  } catch (e) { return Response.json({ error: String(e.message || e).slice(0, 300) }, { status: 500 }); }
}
export const GET = POST;
