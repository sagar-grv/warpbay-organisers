import { whoami } from "../../../lib/session.js";
import { tab } from "../../../lib/store.js";
import { ACT_H, logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
let c = { t: 0, v: null };
// Admins read the whole log. Any signed-in user can add an "export" event (their own identity comes from the session cookie).
export async function GET(req) {
  const w = await whoami(req); if (!w?.admin) return Response.json({ error: "admin only" }, { status: 403 });
  if (!c.v || Date.now() - c.t > 8000) c = { t: Date.now(), v: await tab.read("App Activity", ACT_H) };
  const rows = c.v.map(([at, user, role, action, area, target, detail]) => ({ at, user, role, action, area, target, detail })).filter(r => r.at).reverse();
  return Response.json({ total: rows.length, items: rows.slice(0, 5000) });
}
export async function POST(req) {
  const w = await whoami(req); if (!w) return Response.json({ error: "login required" }, { status: 401 });
  const b = await req.json().catch(() => ({})); if (!b || b.action !== "export") return Response.json({ error: "bad request" }, { status: 400 });
  await logAct(req, { action: "export", area: "export", target: String(b.target || "").slice(0, 60), detail: String(b.detail || "").slice(0, 200) }); return Response.json({ ok: true });
}
