import { addEdit } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  if (!b.inputUrl || !["email", "phone", "address", "org", "reviewed", "bookmark"].includes(b.field)) return Response.json({ error: "bad request" }, { status: 400 });
  if (b.field === "org" && !["Yes", "Maybe", "No"].includes(b.value)) return Response.json({ error: "bad value" }, { status: 400 });
  await addEdit(String(b.inputUrl).slice(0, 300), b.field, String(b.value ?? "").slice(0, 300)); return Response.json({ ok: true });
}
