export const dynamic = "force-dynamic";
export async function POST(req) { return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json", "Set-Cookie": "wb_session=; Path=/; HttpOnly; Secure; Max-Age=0" } }); }
