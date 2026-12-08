import { signGoogle, SESSION_HOURS } from "../../../../lib/session.js";
import { logAct } from "../../../../lib/activity.js";
import { allowedEmails } from "../../../../lib/users.js";
export const dynamic = "force-dynamic";
const back = (o, e) => new Response(null, { status: 302, headers: { Location: o + "/login?e=" + e, "Set-Cookie": "wb_state=; Path=/; Max-Age=0" } });
export async function GET(req) {
  const u = new URL(req.url); const o = u.origin; const code = u.searchParams.get("code"); const state = u.searchParams.get("state");
  const cs = (req.headers.get("cookie") || "").match(/wb_state=([^;]+)/)?.[1];
  if (!code || !state || state !== cs) return back(o, "state");
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: o + "/api/auth/callback", grant_type: "authorization_code" }) });
  if (!r.ok) return back(o, "exchange");
  const j = await r.json(); let p; try { p = JSON.parse(Buffer.from(j.id_token.split(".")[1], "base64url").toString()); } catch { return back(o, "token"); }
  if (!p.email || !p.email_verified || p.aud !== process.env.GOOGLE_CLIENT_ID) return back(o, "token");
  const email = String(p.email).toLowerCase(); const ok = await allowedEmails();
  if (!ok.has(email)) { await logAct(req, { who: { user: email, role: "" }, action: "sign-in denied", area: "access", target: email, detail: "Google account is not on the allowed list" }); return back(o, "denied"); }
  await logAct(req, { who: { user: email, role: "" }, action: "sign-in", area: "access", target: email, detail: "signed in with Google" });
  const h = new Headers({ Location: o + "/" }); h.append("Set-Cookie", `wb_session=${await signGoogle(email)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_HOURS * 3600}`); h.append("Set-Cookie", "wb_state=; Path=/; Max-Age=0");
  return new Response(null, { status: 302, headers: h });
}
