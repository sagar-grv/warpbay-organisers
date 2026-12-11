import { whoami } from "../../../lib/session.js";
import { logAct } from "../../../lib/activity.js";
import { listUsers, changeUser, admins } from "../../../lib/users.js";
export const dynamic = "force-dynamic";
export async function GET(req) {
  const w = await whoami(req); if (!w?.admin) return Response.json({ error: "admin only" }, { status: 403 });
  // A missing users table on this backend should read as "nobody added yet", not as a 500.
  const users = await listUsers().catch(() => null);
  return Response.json(users ? { admins: admins(), users, me: w.email } : { admins: admins(), users: [], me: w.email, warning: "The users list is not available on this backend, so only the built-in admins can sign in." });
}
export async function POST(req) {
  const w = await whoami(req); if (!w?.admin) return Response.json({ error: "admin only" }, { status: 403 });
  const b = await req.json().catch(() => ({})); const email = String(b.email || "").toLowerCase().trim();
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(email) || !["add", "remove"].includes(b.action)) return Response.json({ error: "Enter a valid email address" }, { status: 400 });
  if (b.action === "remove" && admins().includes(email)) return Response.json({ error: "Admins cannot be removed" }, { status: 400 });
  await changeUser(email, b.action, w.email); await logAct(req, { action: b.action === "add" ? "create" : "delete", area: "access", target: email, detail: b.action === "add" ? "allowed to sign in" : "access removed" }); return Response.json({ ok: true });
}
