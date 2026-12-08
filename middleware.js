import { NextResponse } from "next/server";
import { token, readGoogle } from "./lib/session.js";
// Every page and API route needs the app login (cookie from /login). Vercel's cron call is allowed with CRON_SECRET.
export async function middleware(req) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return new NextResponse("Not configured", { status: 503 });
  const { pathname } = req.nextUrl;
  if (pathname === "/login" || pathname === "/api/login" || pathname.startsWith("/api/auth/")) return NextResponse.next();
  const cron = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  if (cron && auth === `Bearer ${cron}`) return NextResponse.next();
  const c = req.cookies.get("wb_session")?.value;
  if (c && c === (await token(pw))) return NextResponse.next();
  if (c && c.startsWith("g.") && (await readGoogle(c))) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: "login required" }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}
export const config = { matcher: "/((?!_next/static|_next/image|favicon.ico).*)" };
