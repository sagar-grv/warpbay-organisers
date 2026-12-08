import { tab } from "../../../lib/store.js";
import { logAct, nameOf } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
const H = ["kind", "name", "payload", "action", "at"];
export async function GET() {
  const notes = Object.create(null), views = Object.create(null), lists = Object.create(null);
  for (const [k, n, p, a] of await tab.read("App Views", H)) {
    if (k === "note") { if (a === "delete" || !p) delete notes[n]; else notes[n] = p; }
    else if (k === "view") { if (a === "delete") delete views[n]; else { try { views[n] = JSON.parse(p); } catch {} } }
    else if (k === "list") { lists[n] = lists[n] || new Set(); if (a === "remove") lists[n].delete(p); else if (a === "add") { if (p) lists[n].add(p); } else if (a === "delete") delete lists[n]; }
  }
  return Response.json({ notes, views, lists: Object.fromEntries(Object.entries(lists).map(([n, s]) => [n, [...s]])) });
}
export async function POST(req) {
  const b = await req.json().catch(() => ({})); const name = String(b.name || "").trim().slice(0, b.kind === "note" ? 300 : 60);
  if (!name || !["view", "list", "note"].includes(b.kind) || !["save", "delete", "add", "remove", "create"].includes(b.action)) return Response.json({ error: "bad request" }, { status: 400 });
  if (b.kind === "list" && b.action === "add" && Array.isArray(b.payload)) {
    const at = new Date().toISOString(); const us = b.payload.slice(0, 1000).map(u => String(u).slice(0, 300));
    const rows = us.map(u => ["list", name, u, "add", at]);
    for (let i = 0; i < rows.length; i += 100) await tab.add("App Views", H, rows.slice(i, i + 100));
    await logAct(req, { action: "update", area: "list", target: name, detail: `added ${us.length} organisers: ` + us.slice(0, 4).map(u => nameOf(u)).join(", ") + (us.length > 4 ? "..." : "") });
    return Response.json({ ok: true, added: us.length });
  }
  const payload = b.kind === "note" ? String(b.payload || "").slice(0, 1000) : b.kind === "view" ? JSON.stringify(b.payload || {}).slice(0, 2000) : String(b.payload || "").slice(0, 300);
  await tab.add("App Views", H, [[b.kind, name, payload, b.action === "create" ? "add" : b.action, new Date().toISOString()]]);
  const act = b.action === "create" ? "create" : b.action === "delete" ? "delete" : b.action === "remove" ? "update" : b.action === "add" ? "update" : "update";
  const area = b.kind === "note" ? "note" : b.kind === "view" ? "saved view" : "list";
  const det = b.kind === "note" ? (b.action === "delete" || !payload ? "note removed" : "note: " + payload.slice(0, 200)) : b.kind === "list" ? (b.action === "create" ? "list created" : b.action === "delete" ? "list deleted" : b.action === "remove" ? "removed " + nameOf(payload) : "added " + nameOf(payload)) : (b.action === "delete" ? "view deleted" : "view saved");
  await logAct(req, { action: act, area, target: b.kind === "note" ? nameOf(name) : name, detail: det });
  return Response.json({ ok: true });
}
