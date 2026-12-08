import { logAct } from "../../../lib/activity.js";
import { derive } from "../../../lib/derive.js";
import { groupDupes } from "../../../lib/dupes.js";
import { readRows, readEdits, applyEdits, getKeywords, addEdit, tab, readMerges, bustMerges } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
const MH = ["url", "keptAs", "snapshot", "at", "action"], VH = ["kind", "name", "payload", "action", "at"];
const FIELDS = ["email", "phone", "address"];
const load = async () => { const [ed, raw, kw] = await Promise.all([readEdits(), readRows(), getKeywords().catch(() => null)]); const K = kw || (await import("../../../lib/derive.js")).DEFAULT_KW; return raw.map(r => derive(applyEdits(r, ed), K)); };
const slim = r => ({ inputUrl: r.inputUrl, status: r.status, name: r.name || "", url: r.url || "", org: r.org || "", type: r.type || "", email: r.email || { v: "", c: 0 }, phone: r.phone || { v: "", c: 0 }, address: r.address || { v: "", c: 0 }, events: (r.events?.list || []).length, evNames: (r.events?.list || []).slice(0, 3).map(e => e.v), overall: r.overall || 0, scannedAt: r.scannedAt || "", edited: r.edited || [], bookmarked: !!r.bookmarked, description: (r.description || "").slice(0, 160), error: r.error || "" });
export async function GET() {
  const [rows, m] = await Promise.all([load(), readMerges()]); const hist = m.raw || [];
  const imp = new Set((await tab.read("App Imports", ["url", "name", "source", "at"])).map(a => (a[0] || "").trim())); const groups = groupDupes(rows, m.separate, imp).map(g => ({ id: g.id, reasons: g.reasons, members: g.members.map(slim) }));
  const done = new Map(); for (const [u, keep, snap, at, act] of hist) { if (act === "merged") { const x = done.get(at) || { at, keep, removed: [] }; let n = ""; try { n = JSON.parse(snap).removed?.name || ""; } catch {} x.removed.push({ url: u, name: n }); done.set(at, x); } }
  const live = [...done.values()].map(x => ({ ...x, removed: x.removed.filter(r => m.merged.has(r.url) && m.merged.get(r.url).at === x.at) })).filter(x => x.removed.length).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
  const name = u => rows.find(r => r.inputUrl === u)?.name || u;
  return Response.json({ groups, merged: live.map(x => ({ ...x, keepName: name(x.keep) })), separate: m.separate.size });
}
// Merge/undo writes edits, views and merges in several calls; a queue keeps two of them from interleaving.
let q = Promise.resolve();
export async function POST(req) { const run = q.then(() => post(req)); q = run.catch(() => {}); try { return await run; } catch (e) { console.error("DUPES POST", e?.message, e?.stack?.split("\n").slice(0,4).join(" | ")); return Response.json({ error: "Merge failed, nothing was changed. Try again in a minute. (" + String(e?.message || e).slice(0, 120) + ")" }, { status: 500 }); } }
async function post(req) {
  const b = await req.json().catch(() => ({})); const at = new Date().toISOString(); const s = v => String(v ?? "").slice(0, 300);
  if (b.action === "separate") { const us = (Array.isArray(b.urls) ? b.urls : []).slice(0, 12).map(s); if (us.length < 2) return Response.json({ error: "bad request" }, { status: 400 }); await tab.add("App Merges", MH, us.map(u => [u, "", "", at, "separate"])); bustMerges(); return Response.json({ ok: true }); }
  if (b.action === "unseparate") { const m = await readMerges(); await tab.add("App Merges", MH, [...m.separate].map(u => [u, "", "", at, "unseparate"])); bustMerges(); return Response.json({ ok: true }); }
  if (b.action === "undo") {
    const m = await readMerges(); const items = [...m.merged].filter(([, v]) => v.at === String(b.at)); if (!items.length) return Response.json({ error: "Nothing to undo" }, { status: 404 });
    let prev = {}; for (const [, v] of items) { try { prev = JSON.parse(v.snap).prev || prev; } catch {} } const keep = items[0][1].keep; const ch = (() => { try { return JSON.parse(items[0][1].snap).changed || []; } catch { return []; } })();
    for (const f of ch) await addEdit(keep, f, f === "bookmark" ? "0" : String(prev[f] ?? ""));
    await tab.add("App Merges", MH, items.map(([u, v]) => [u, v.keep, "", at, "undone"])); bustMerges(); await logAct(req, { action: "restore", area: "duplicates", target: keep, detail: `merge undone, ${items.length} organiser(s) restored` }); return Response.json({ ok: true, restored: items.length });
  }
  if (b.action !== "merge") return Response.json({ error: "bad request" }, { status: 400 });
  const keep = s(b.keep), rem = [...new Set((Array.isArray(b.remove) ? b.remove : []).map(s))].filter(u => u !== keep);
  if (!keep || !rem.length || rem.length > 8) return Response.json({ error: "Pick one to keep and at least one to merge into it." }, { status: 400 });
  const rows = await load(); const by = new Map(rows.map(r => [r.inputUrl, r])); const K = by.get(keep);
  if (!K || rem.some(u => !by.has(u))) return Response.json({ error: "One of those organisers no longer exists. Reload the page." }, { status: 404 });
  const all = [K, ...rem.map(u => by.get(u))]; const picks = b.picks || {}; const changed = []; const prev = { name: K.name || "", org: K.org || "", bookmark: K.bookmarked ? "1" : "0" }; for (const f of FIELDS) prev[f] = K[f]?.v || "";
  const val = (r, f) => f === "name" || f === "org" ? r[f] || "" : r[f]?.v || "";
  try {
  for (const f of [...FIELDS, "name", "org"]) {
    let src = picks[f] && all.find(r => r.inputUrl === picks[f]);
    if (!src) { src = K; if (!val(K, f)) { const c = rem.map(u => by.get(u)).filter(r => val(r, f)).sort((a, z) => (z[f]?.c || 0) - (a[f]?.c || 0))[0]; if (c) src = c; } }
    const v = val(src, f); if (v && v !== val(K, f)) { await addEdit(keep, f, v.slice(0, 300)); changed.push(f); }
  }
  if (!K.bookmarked && rem.some(u => by.get(u).bookmarked)) { await addEdit(keep, "bookmark", "1"); changed.push("bookmark"); }
  // lists and notes follow the kept organiser, nothing is dropped
  const lists = {}, notes = {}; for (const [k, n, p, a] of await tab.read("App Views", VH)) { if (k === "list") { lists[n] = lists[n] || new Set(); if (a === "remove") lists[n].delete(p); else if (a === "add" && p) lists[n].add(p); else if (a === "delete") delete lists[n]; } else if (k === "note") { if (a === "delete" || !p) delete notes[n]; else notes[n] = p; } }
  const vrows = []; for (const [n, st] of Object.entries(lists)) if (!st.has(keep) && rem.some(u => st.has(u))) vrows.push(["list", n, keep, "add", at]);
  const nt = rem.map(u => notes[u]).filter(Boolean); if (nt.length) vrows.push(["note", keep, [notes[keep], ...nt].filter(Boolean).join(" / ").slice(0, 1000), "save", at]);
  if (vrows.length) await tab.add("App Views", VH, vrows);
  await tab.add("App Merges", MH, rem.map(u => { const r = by.get(u); return [u, keep, JSON.stringify({ prev, changed, removed: { name: r.name, email: r.email?.v || "", phone: r.phone?.v || "", address: r.address?.v || "", overall: r.overall || 0, events: (r.events?.list || []).length } }).slice(0, 4000), at, "merged"]; }));
  } catch (e) { for (const f of changed) { try { await addEdit(keep, f, f === "bookmark" ? "0" : String(prev[f] ?? "")); } catch {} } throw e; }
  bustMerges(); await logAct(req, { action: "update", area: "duplicates", target: K.name || keep, detail: `merged ${rem.length} duplicate(s) into it (hidden, undo possible): ` + rem.map(u => by.get(u).name || u).join(", ") + (changed.length ? " | fields taken: " + changed.join(", ") : "") }); return Response.json({ ok: true, merged: rem.length, changed });
}
