import { logAct } from "../../../../lib/activity.js";
export const dynamic = "force-dynamic";
export async function POST(req) { await logAct(req, { action: "sign-out", area: "access", target: "", detail: "signed out" }); return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "Set-Cookie": "wb_session=; Path=/; HttpOnly; Secure; Max-Age=0" } }); }
