export async function token(pw) {
  const data = new TextEncoder().encode("warpbay-session:" + pw + ":" + (process.env.CRON_SECRET || ""));
  const h = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

// Google sign-in sessions: "g.<base64url email>.<expiry ms>.<hmac>". The password session (token above) stays valid as the admin fallback.
const enc = new TextEncoder();
const b64 = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = s => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
async function hmac(msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode("warpbay-g:" + (process.env.APP_PASSWORD || "") + ":" + (process.env.CRON_SECRET || "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg)))].map(b => b.toString(16).padStart(2, "0")).join("");
}
// One lifetime for every kind of session, in one place. Cookies and signatures both use it.
export const SESSION_SECONDS = 12 * 3600;
export const SESSION_HOURS = SESSION_SECONDS / 3600;
export async function signGoogle(email) { const exp = Date.now() + SESSION_HOURS * 3600e3; const p = b64(email) + "." + exp; return "g." + p + "." + await hmac(p); }
export async function readGoogle(cookie) {
  if (!cookie || !cookie.startsWith("g.")) return null; const [, e, exp, sig] = cookie.split("."); if (!e || !exp || !sig) return null;
  if (Date.now() > +exp || sig !== await hmac(e + "." + exp)) return null; try { return unb64(e); } catch { return null; }
}
export async function whoami(req) {
  const c = req.cookies?.get ? req.cookies.get("wb_session")?.value : (req.headers.get("cookie") || "").match(/wb_session=([^;]+)/)?.[1];
  const pw = process.env.APP_PASSWORD; if (!c) return null;
  const emergency = (process.env.EMERGENCY_ADMIN_EMAIL || "").trim().toLowerCase();
  if (pw && emergency && c === await token(pw)) { const admins = (process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim()); return { email: emergency, admin: admins.includes(emergency) }; }
  const email = await readGoogle(c); if (!email) return null;
  const admins = (process.env.ADMIN_EMAILS || "").toLowerCase().split(",").map(s => s.trim());
  return { email, admin: admins.includes(email.toLowerCase()) };
}
