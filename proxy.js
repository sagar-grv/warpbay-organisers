import { NextResponse } from "next/server";
import { token, readGoogle } from "./lib/session.js";
import { isAllowed } from "./lib/allow.js";
import { isAdminEmail } from "./lib/auth-policy.js";
// Every page and API route needs the app login (cookie from /login). Vercel's cron call is allowed with CRON_SECRET.
// Two checks run on every request, not only at sign-in: the person is still on the allow-list, and a
// request that changes data came from this site. A removed user loses their open session at once.
const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const clear = r => { r.headers.append("Set-Cookie", "wb_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"); return r; };
const no = (req, status, message) => req.nextUrl.pathname.startsWith("/api/")
  ? NextResponse.json({ error: message }, { status })
  : NextResponse.redirect(new URL("/login?e=denied", req.url));

export async function proxy(req) {
  if(process.env.VERCEL_ENV === "preview" && (process.env.SCREEN_PREVIEW_ENABLED !== "1" || !process.env.SCREEN_DATABASE_URL)) return new NextResponse("Preview database is not configured", {status:503});
  const pw = process.env.APP_PASSWORD;
  if (!pw) return new NextResponse("Not configured", { status: 503 });
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname === "/api/login" || pathname.startsWith("/api/auth/")) return NextResponse.next();
  const focusedApi=pathname==="/api/jobs"||pathname==="/api/catalog"||pathname==="/api/users"||pathname.startsWith("/api/admin/");
  const legacyCompute=/^\/api\/(?:chat|discover|enrich|render|scan|qualify|autopilot)(?:\/|$)/.test(pathname);
  if(process.env.VERCEL==="1"&&legacyCompute)return no(req,410,"Legacy compute is paused to preserve free resources");
  const legacyApi=pathname.startsWith("/api/")&&!focusedApi;
  const cron = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  if (cron && auth === `Bearer ${cron}` && (pathname==="/api/jobs"||pathname==="/api/catalog")) return NextResponse.next();
  // A browser sends Origin on every cross-site POST, so this is the cheap CSRF check: same site only.
  if (MUTATING.has(req.method)) {
    const origin = req.headers.get("origin"), site = req.headers.get("sec-fetch-site");
    // Compare against the host this request arrived on: a browser cannot forge Host, and this still
    // holds behind Vercel's proxy, on a preview URL or on a custom domain.
    const host = req.headers.get("host") || req.nextUrl.host;
    const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "");
    if ((origin && origin !== `${proto}://${host}`) || (site && site !== "same-origin" && site !== "none")) return no(req, 403, "cross-site request refused");
  }
  const c = req.cookies.get("wb_session")?.value;
  // The shared password is an emergency door only: it works when EMERGENCY_ADMIN_EMAIL is set, and
  // then only as that one account. Without it, the password cookie is refused like any other.
  const emergency = (process.env.EMERGENCY_ADMIN_EMAIL || "").trim().toLowerCase();
  if (c && emergency && c === (await token(pw))) {if(process.env.VERCEL==="1"&&legacyApi&&MUTATING.has(req.method))return no(req,410,"Legacy mutations paused in the free-resource release");return (await isAllowed(emergency)) ? NextResponse.next() : clear(no(req,401,"not allowed"));}
  if (c && c.startsWith("g.")) {
    const email = await readGoogle(c);
    if (email) {if(legacyApi&&!isAdminEmail(email))return no(req,403,"Administrator access required");if(process.env.VERCEL==="1"&&legacyApi&&MUTATING.has(req.method))return no(req,410,"Legacy mutations paused in the free-resource release");return (await isAllowed(email)) ? NextResponse.next() : clear(no(req,401,"not allowed"));}
  }
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "login required" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}
export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
