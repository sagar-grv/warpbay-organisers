import { logActBounded } from "../../../lib/activity.js";
import { token, SESSION_SECONDS } from "../../../lib/session.js";
export const dynamic = "force-dynamic";
const tries = new Map(); const WINDOW = 15 * 60 * 1000, MAXFAIL = 10;
const failsFor = ip => { const now = Date.now(); const a = (tries.get(ip) || []).filter(t => now - t < WINDOW); tries.set(ip, a); if (tries.size > 500) for (const [k, v] in tries) if (!v.some(t => now - t < WINDOW)) tries.delete(k); return a; };
// The shared password is an emergency door, not a login: it only works when EMERGENCY_ADMIN_EMAIL is
// set, and then it signs in as that one account. Everyone else signs in with Google.
export async function POST(req) {
  const emergency = (process.env.EMERGENCY_ADMIN_EMAIL || "").trim().toLowerCase();
  if (!emergency) return Response.json({ ok: false, error: "Password sign-in is off. Use Google sign-in." }, { status: 403 });
  const origin = req.headers.get("origin"), site = req.headers.get("sec-fetch-site");
  const url = new URL(req.url); const host = req.headers.get("host") || url.host; const proto = req.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  if ((origin && origin !== proto + "://" + host) || (site && site !== "same-origin" && site !== "none")) return Response.json({ ok: false, error: "cross-site request refused" }, { status: 403 });
  const ip = (req.headers.get("x-forwarded-for") || "x").split(",")[0].trim();
  const { password } = await req.json().catch(() => ({}));
  // Read the body first, then check and record the failure with no await in between, so two
  // requests arriving together cannot both pass the limit check.
  const fails = failsFor(ip);
  if (fails.length >= MAXFAIL) return Response.json({ ok: false, error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  const pw = process.env.APP_PASSWORD;
  if (!pw || password !== pw) { fails.push(Date.now()); await logActBounded(req, { who: { user: "unknown", role: "" }, action: "sign-in denied", area: "access", target: "emergency password", detail: "wrong password, IP " + ip.slice(0, 45) }); await new Promise(r => setTimeout(r, 600)); return Response.json({ ok: false }, { status: 401 }); }
  tries.delete(ip); await logActBounded(req, { who: { user: emergency, role: "admin" }, action: "sign-in", area: "access", target: "emergency password", detail: "signed in as the emergency admin, IP " + ip.slice(0, 45) }); const res = Response.json({ ok: true });
  res.headers.append("Set-Cookie", `wb_session=${await token(pw)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_SECONDS}`);
  return res;
}

