import { whoami } from "../../../../lib/session.js";
export const dynamic = "force-dynamic";
export async function GET(req) { const w = await whoami(req); return Response.json(w ? { email: w.email, admin: w.admin } : { email: null }, { status: w ? 200 : 401 }); }
