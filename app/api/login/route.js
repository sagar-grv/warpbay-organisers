import { token } from "../../../lib/session.js";
export const dynamic = "force-dynamic";
const tries = new Map();
export async function POST(req) {
  const ip = req.headers.get("x-forwarded-for") || "x"; const n = (tries.get(ip) || 0) + 1; tries.set(ip, n);
  if (n > 20) return Response.json({ ok: false }, { status: 429 });
  const { password } = await req.json().catch(() => ({}));
  const pw = process.env.APP_PASSWORD;
  if (!pw || password !== pw) { await new Promise(r => setTimeout(r, 600)); return Response.json({ ok: false }, { status: 401 }); }
  const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `wb_session=${await token(pw)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
  return res;
}
