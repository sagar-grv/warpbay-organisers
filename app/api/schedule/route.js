import { logAct } from "../../../lib/activity.js";
import { getSchedule, setSchedule, DAYS, readRows } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
export async function GET() {
  const s = await getSchedule(); const d = DAYS[s.every]; const rows = await readRows();
  const stale = d ? rows.filter(r => !r.scannedAt || Date.parse(r.scannedAt) < Date.now() - d * 864e5).length : 0;
  return Response.json({ ...s, stale, total: rows.length });
}
export async function POST(req) {
  const b = await req.json().catch(() => ({})); if (!["off", "daily", "weekly", "monthly"].includes(b.every)) return Response.json({ error: "bad value" }, { status: 400 });
  await setSchedule({ every: b.every }); await logAct(req, { action: "update", area: "settings", target: "automatic refresh", detail: "set to " + b.every }); return Response.json({ ok: true });
}
