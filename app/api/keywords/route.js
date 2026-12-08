import { getKeywords, setKeywords } from "../../../lib/store.js";
import { logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
export async function GET() { return Response.json({ keywords: await getKeywords() }); }
export async function POST(req) {
  const b = await req.json().catch(() => ({})); const out = {};
  for (const [k, w] of Object.entries(b.keywords || {})) { const key = String(k).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().slice(0, 30); const n = Math.max(0, Math.min(10, +w || 0)); if (key && n) out[key] = n; }
  if (!Object.keys(out).length || Object.keys(out).length > 60) return Response.json({ error: "need 1 to 60 keywords" }, { status: 400 });
  await setKeywords(out); await logAct(req, { action: "update", area: "keywords", target: Object.keys(out).length + " keywords", detail: Object.entries(out).map(([k, w]) => k + "=" + w).join(", ").slice(0, 400) }); return Response.json({ ok: true, keywords: out });
}
