import { logAct } from "../../../lib/activity.js";
import { getAutopilot, setAutopilot, readRows } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
export async function GET() { const rows = await readRows(); return Response.json({ settings: await getAutopilot(), gaps: rows.filter(r => r.status === "ok" && (!r.email?.v || !r.address?.v || !r.phone?.v)).length }); }
export async function POST(req) { const b = await req.json().catch(() => ({})); await setAutopilot(b); await logAct(req, { action: "update", area: "settings", target: "auto-pilot", detail: ["links", "pdf", "img", "yt"].map(k => k + ":" + (b[k] ? "on" : "off")).join(" ") }); return Response.json({ ok: true }); }
