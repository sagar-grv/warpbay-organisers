import { tab } from "../../../lib/store.js";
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
  if (b.kind === "list" && b.action === "add" && Array.isArray(b.payload)) { const at = new Date().toISOString(); await tab.add("App Views", H, b.payload.slice(0, 100).map(u => ["list", name, String(u).slice(0, 300), "add", at])); return Response.json({ ok: true }); }
  const payload = b.kind === "note" ? String(b.payload || "").slice(0, 1000) : b.kind === "view" ? JSON.stringify(b.payload || {}).slice(0, 2000) : String(b.payload || "").slice(0, 300);
  await tab.add("App Views", H, [[b.kind, name, payload, b.action === "create" ? "add" : b.action, new Date().toISOString()]]);
  return Response.json({ ok: true });
}
