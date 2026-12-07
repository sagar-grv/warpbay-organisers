import { scanOne } from "../../../lib/scrape.js";
import { readRows, upsertRows } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const guard = u => Promise.race([scanOne(u, { deep: true }), new Promise(r => setTimeout(() => r({ url: u, status: "failed", error: "timeout" }), 45000))]).catch(e => ({ url: u, status: "failed", error: String(e.message || e).slice(0, 80) }));
const needs = r => r.status === "ok" && (!r.email?.v || !r.address?.v || !r.phone?.v);
// Auto-pilot "fill the gaps": follows connected pages of organisers that have a missing field and fills ONLY empty fields.
// It never overwrites a value that is already there, and a failed attempt changes nothing except the "deep" marker.
export async function POST(req) {
  try {
    const n = Math.min(8, +(new URL(req.url).searchParams.get("n") || 4)); const rows = await readRows();
    const todo = rows.filter(r => needs(r) && !/deep2/.test(r.ai || ""));
    const batch = todo.slice(0, n);
    const res = await Promise.all(batch.map(async r => ({ r, x: await guard(r.inputUrl) })));
    const out = [], filled = [];
    for (const { r, x } of res) {
      const m = { ...r, ai: ((r.ai || "").replace(/\+?deep2?/g, "") + "+deep2").replace(/^\+/, "") };
      if (x.status === "ok") {
        const got = [];
        for (const f of ["email", "phone", "address"]) if (!m[f]?.v && x[f]?.v) { m[f] = x[f]; got.push(f); }
        if (!(m.events?.list || []).length && (x.events?.list || []).length) { m.events = x.events; got.push("events"); }
        if (got.length) {
          const have = [m.email?.c, m.address?.c, m.events?.c, m.phone?.c].filter(Boolean);
          m.overall = have.length ? Math.round(have.reduce((a, b) => a + b, 0) / have.length) : 0; m.completeness = have.length * 25;
          filled.push({ u: r.inputUrl, name: r.name, got, pages: x.pages || 1 });
        }
      }
      out.push(m);
    }
    if (out.length) await upsertRows(out);
    return Response.json({ scanned: batch.length, filled, remaining: Math.max(0, todo.length - batch.length) });
  } catch (e) { return Response.json({ error: String(e.message || e).slice(0, 300) }, { status: 500 }); }
}
export const GET = POST;
