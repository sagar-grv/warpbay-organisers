import { logActBounded } from "../../../lib/activity.js";
import { token } from "../../../lib/session.js";
export const dynamic = "force-dynamic";
const tries = new Map(); const WINDOW = 15 * 60 * 1000, MAXFAIL = 10;
const failsFor = ip => { const now = Date.now(); const a = (tries.get(ip) || []).filter(t => now - t < WINDOW); tries.set(ip, a); if (tries.size > 500) for (const [k, v] in tries) if (!v.some(t => now - t < WINDOW)) tries.delete(k); return a; };
export async function POST(req) {
  const ip = (req.headers.get("x-forwarded-for") || "x").split(",")[0].trim();
  const { password } = await req.json().catch(() => ({}));
  // Read the body first, then check and record the failure with no await in between, so two
  // requests arriving together cannot both pass the limit check.
  const fails = failsFor(ip);
  if (fails.length >= MAXFAIL) return Response.json({ ok: false, error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  const pw = process.env.APP_PASSWORD;
  if (!pw || password !== pw) { fails.push(Date.now()); await logActBounded(req, { who: { user: "unknown", role: "" }, action: "sign-in denied", area: "access", target: "password", detail: "wrong password, IP " + ip.slice(0, 45) }); await new Promise(r => setTimeout(r, 600)); return Response.json({ ok: false }, { status: 401 }); }
  tries.delete(ip); await logActBounded(req, { who: { user: "password login (shared)", role: "admin" }, action: "sign-in", area: "access", target: "password", detail: "signed in with the shared password, IP " + ip.slice(0, 45) }); const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `wb_session=${await token(pw)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
  return res;
}
