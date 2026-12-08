import { addEdit, peekOld } from "../../../lib/store.js";
import { logAct, nameOf } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  if (!b.inputUrl || !["email", "phone", "address", "org", "reviewed", "bookmark"].includes(b.field)) return Response.json({ error: "bad request" }, { status: 400 });
  if (b.field === "org" && !["Yes", "Maybe", "No"].includes(b.value)) return Response.json({ error: "bad value" }, { status: 400 });
  const u = String(b.inputUrl).slice(0, 300), v = String(b.value ?? "").slice(0, 300); const old = peekOld(u, b.field); const nm = nameOf(u);
  await addEdit(u, b.field, v);
  const what = b.field === "bookmark" ? (v === "1" ? "starred (saved)" : "un-starred") : b.field === "reviewed" ? (v === "1" ? "approved" : "approval undone") : `${b.field}: ${old ? old : "(empty)"} -> ${v || "(empty)"}`;
  await logAct(req, { action: "update", area: "organiser", target: nm, detail: what + (nm !== u ? " | " + u : "") }); return Response.json({ ok: true });
}
