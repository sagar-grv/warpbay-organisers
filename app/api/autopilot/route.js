import { getAutopilot, setAutopilot, readRows } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
export async function GET() { const rows = await readRows(); return Response.json({ settings: await getAutopilot(), gaps: rows.filter(r => r.status === "ok" && (!r.email?.v || !r.address?.v || !r.phone?.v)).length }); }
export async function POST(req) { const b = await req.json().catch(() => ({})); await setAutopilot(b); return Response.json({ ok: true }); }
