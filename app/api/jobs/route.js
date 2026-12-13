import * as XLSX from "xlsx";
import { createJob, addUrls, listJobs, readJob, runSlice, exportRows, hideJob, normalize, MAX_URLS } from "../../../lib/jobs.js";
import { logAct } from "../../../lib/activity.js";
import { inFunction, queueScan, queuedBody } from "../../../lib/runner.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const fail = (m, s = 400) => Response.json({ error: m }, { status: s });
export async function GET(req) {
  const sp = new URL(req.url).searchParams; const id = sp.get("id");
  try {
    if (!id) return Response.json({ jobs: await listJobs() });
    const jr = await readJob(id); if (!jr) return fail("Job not found", 404);
    const kind = sp.get("export");
    if (kind) {
      if (!["organizers", "unverified", "failed"].includes(kind)) return fail("Unknown download");
      const { head, rows } = exportRows(jr, kind); const base = `${jr.job.name.replace(/[^\w-]+/g, "_")}-${kind}`;
      if (sp.get("format") === "xlsx") { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([head, ...rows]), kind.slice(0, 30)); return new Response(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${base}.xlsx"` } }); }
      const q = v => '"' + String(v ?? "").replace(/"/g, '""') + '"';
      return new Response("\uFEFF" + [head, ...rows].map(r => r.map(q).join(",")).join("\r\n"), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${base}.csv"` } });
    }
    const { m, ...out } = jr; return Response.json(out);
  } catch { return fail("Could not load jobs. Try again.", 500); }
}
export async function POST(req) {
  const sp = new URL(req.url).searchParams; const b = await req.json().catch(() => ({}));
  try {
    if (sp.get("hide")) { const ok = await hideJob(sp.get("hide")); if (ok) await logAct(req, { action: "hide", area: "job", target: sp.get("hide"), detail: "hidden from list, data kept" }); return ok ? Response.json({ hidden: true }) : fail("Job not found", 404); }
    if (sp.get("run") && !inFunction()) { const jobId = sp.get("run"); const q = await queueScan({ batch: 2, why: "job run", jobId }); return Response.json(queuedBody(q, { jobId })); }
    if (sp.get("run")) return Response.json(await runSlice(sp.get("run"), { n: Math.min(5, +sp.get("n") || 5), slot: Math.max(0, Math.min(19, +sp.get("slot") || 0)) }));
    const list = Array.isArray(b.urls) ? b.urls : []; if (list.length > 500) return fail("Send up to 500 websites per request.");
    const { urls, bad, dup } = normalize(list);
    if (b.jobId) { await addUrls(String(b.jobId), urls); return Response.json({ added: urls.length, bad, dup }); }
    if (!urls.length) return fail("No valid website addresses found.");
    if (+b.total > MAX_URLS) return fail("Up to " + MAX_URLS + " websites per upload.");
    const id = await createJob({ name: b.name, depth: b.depth, conditions: b.conditions, fields: Array.isArray(b.fields) ? b.fields.slice(0, 12) : [], urls });
    await logAct(req, { action: "create", area: "job", target: String(b.name || "job").slice(0, 60), detail: `depth ${b.depth}, first chunk ${urls.length} sites` });
    return Response.json({ jobId: id, added: urls.length, bad, dup });
  } catch { return fail("That did not work. Try again.", 500); }
}
