import { readRows, tab, readMerges, bustMerges } from "../../../lib/store.js";
import { logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
const MH = ["url", "keptAs", "snapshot", "at", "action"];
// Delete = hide in the app. The sheet rows are never removed. Undo brings them back.
export async function GET(req) {
  const m = await readMerges(); const by = new Map(); const items = []; const counts = { removed: 0, merged: 0 };
  for (const [u, v] of m.merged) {
    let name = u; try { name = JSON.parse(v.snap).n || u; } catch {}
    const action = v.hidden ? "removed" : "merged"; counts[action]++;
    if (v.hidden) { const b = by.get(v.at) || { at: v.at, n: 0, names: [], action: "removed" }; b.n++; if (b.names.length < 3) b.names.push(name); by.set(v.at, b); }
    items.push({ url: u, name, at: v.at, action, into: v.hidden ? "" : v.keep });
  }
  const batches = [...by.values()].sort((a, z) => z.at.localeCompare(z.at));
  if (new URL(req.url).searchParams.get("items")) return Response.json({ batches: batches.slice(0, 50), items, counts });
  return Response.json({ batches: batches.slice(0, 10), counts });
}
export async function POST(req) {
  try {
    const b = await req.json().catch(() => ({})); const at = new Date().toISOString();
    if (b.action === "hide") {
      const urls = [...new Set((Array.isArray(b.urls) ? b.urls : []).map(u => String(u).slice(0, 300)))];
      if (!urls.length || urls.length > 3000) return Response.json({ error: "Pick between 1 and 3000 organisers." }, { status: 400 });
      const rows = await readRows(); const by = new Map(rows.map(r => [r.inputUrl, r])); const ok = urls.filter(u => by.has(u));
      if (!ok.length) return Response.json({ error: "Those organisers no longer exist. Reload the page." }, { status: 404 });
      await tab.add("App Merges", MH, ok.map(u => [u, "", JSON.stringify({ n: (by.get(u).name || "").slice(0, 80) }), at, "hidden"]));
      bustMerges(); await logAct(req, { action: "delete", area: "organiser", target: ok.length === 1 ? (by.get(ok[0]).name || ok[0]) : ok.length + " organisers", detail: "hidden in the app (undo possible): " + ok.slice(0, 8).map(u => by.get(u).name || u).join(", ") + (ok.length > 8 ? ", +" + (ok.length - 8) + " more" : "") }); return Response.json({ ok: true, hidden: ok.length, at });
    }
    if (b.action === "restore") {
      const url = String(b.url || "").slice(0, 300);
      const m = await readMerges(); const hit = m.merged.get(url);
      if (!url || !hit) return Response.json({ error: "That organiser is not in the trash." }, { status: 404 });
      await tab.add("App Merges", MH, [[url, "", "", at, "undone"]]); bustMerges();
      await logAct(req, { action: "restore", area: "organiser", target: url.slice(0, 120), detail: "restored from trash" });
      return Response.json({ ok: true, restored: 1 });
    }
    if (b.action === "undo") {
      const m = await readMerges(); const items = [...m.merged].filter(([, v]) => v.hidden && v.at === String(b.at));
      if (!items.length) return Response.json({ error: "Nothing to restore" }, { status: 404 });
      await tab.add("App Merges", MH, items.map(([u]) => [u, "", "", at, "undone"])); bustMerges(); await logAct(req, { action: "restore", area: "organiser", target: items.length + " organisers", detail: "brought back after delete: " + items.slice(0, 6).map(([, v]) => { try { return JSON.parse(v.snap).n; } catch { return ""; } }).filter(Boolean).join(", ") }); return Response.json({ ok: true, restored: items.length });
    }
    return Response.json({ error: "bad request" }, { status: 400 });
  } catch (e) { console.error("HIDE", e?.message); return Response.json({ error: "Could not delete. Nothing was changed, try again in a minute." }, { status: 500 }); }
}
