export const dynamic = "force-dynamic";
export async function GET(req) {
  const id = process.env.GOOGLE_CLIENT_ID; const u = new URL(req.url);
  if (!id) return Response.redirect(u.origin + "/login?e=notconfigured", 302);
  const state = crypto.randomUUID();
  const g = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  g.search = new URLSearchParams({ client_id: id, redirect_uri: u.origin + "/api/auth/callback", response_type: "code", scope: "openid email", state, prompt: "select_account", access_type: "online" }).toString();
  const res = new Response(null, { status: 302, headers: { Location: g.toString() } });
  res.headers.append("Set-Cookie", `wb_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
  return res;
}
