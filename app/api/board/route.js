import { readRows, readEdits, applyEdits, getKeywords, tab } from "../../../lib/store.js";
import { derive } from "../../../lib/derive.js";
import { logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
const PH = ["event_key", "company", "role", "source", "at"];
// The organiser board (whr-parity): competing events by shared exhibitors, churn markers, prospects.
// All computed from our own scans - every exhibitor list came from the organiser's own site.
export async function GET(req) {
  const url = new URL(req.url).searchParams.get("url") || "";
  const [raw, ed, kw] = await Promise.all([readRows(), readEdits(), getKeywords().catch(() => null)]);
  const K = kw || (await import("../../../lib/derive.js")).DEFAULT_KW;
  const rows = raw.map(r => derive(applyEdits(r, ed), K));
  const org = rows.find(r => r.inputUrl === url);
  if (!org) return Response.json({ error: "Organiser not found" }, { status: 404 });
  const praw = await Promise.resolve().then(() => tab.read("App Participants", PH)).catch(() => []);
  // latest record per event+company wins
  const byEvent = new Map(), seen = new Set();
  for (const [key, company, role, source, at] of [...praw].reverse()) { const k = key + "|" + company.toLowerCase(); if (seen.has(k)) continue; seen.add(k); (byEvent.get(key) || byEvent.set(key, []).get(key)).push({ company, role, at }); }
  // Dates in the data are free text. Parse only what is unambiguous (4-digit year, optional month name); never guess.
const MON = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const ym = t => { t = String(t || ""); const y = t.match(/\b(19|20)\d\d\b/g); if (!y || new Set(y).size > 1) return null; const m = [...new Set((t.toLowerCase().match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/g) || []).map(x => MON.indexOf(x.slice(0, 3))))]; return { y: +y[0], m: m.length === 1 ? m[0] : null }; };
// -1 if a is earlier than b, 1 if later, 0 when it cannot be told safely
const cmp = (a, b) => { a = ym(a); b = ym(b); if (!a || !b) return 0; if (a.y !== b.y) return a.y < b.y ? -1 : 1; if (a.m == null || b.m == null || a.m === b.m) return 0; return a.m < b.m ? -1 : 1; };
const evKey = (u, e) => u + "|" + e.v + "|" + (e.date || "");
  const mine = (org.events?.list || []).map(e => ({ key: evKey(org.inputUrl, e), name: e.v, date: e.date || "" }));
  const myCo = new Map(); for (const m of mine) for (const p of byEvent.get(m.key) || []) myCo.set(p.company.toLowerCase(), { company: p.company, event: m.name, date: m.date });
  // every other event that has participants, ranked by exhibitors shared with my events
  const competing = [];
  for (const o of rows) {
    if (o.inputUrl === org.inputUrl || o.status !== "ok") continue;
    for (const e of o.events?.list || []) {
      const ps = (byEvent.get(evKey(o.inputUrl, e)) || []).filter(p => myCo.has(p.company.toLowerCase()));
      if (ps.length) competing.push({ organiser: o.name || o.inputUrl, url: o.inputUrl, event: e.v, date: e.date || "", shared: ps.length, exhibitors: ps.map(p => p.company).slice(0, 8) });
    }
  }
  competing.sort((a, b) => b.shared - a.shared);
  // churn: my exhibitors seen at a competing event with a later edition date
  const churn = [];
  for (const c of competing) {
    if (!c.date) continue;
    for (const p of c.exhibitors) { const m = myCo.get(p.toLowerCase()); if (m && m.date && cmp(m.date, c.date) < 0) churn.push({ company: p, wasAt: m.event + (m.date ? " " + m.date : ""), nowAt: c.event + " " + c.date }); }
  }
  // prospects: exhibitors at competing events who never exhibited with this organiser
  const proMap = new Map();
  for (const o of rows) {
    if (o.inputUrl === org.inputUrl || o.status !== "ok") continue;
    for (const e of o.events?.list || []) for (const p of byEvent.get(evKey(o.inputUrl, e)) || []) {
      const k = p.company.toLowerCase(); if (myCo.has(k) || proMap.has(k)) continue;
      proMap.set(k, { company: p.company, seenAt: e.v, organiser: o.name || "" });
    }
  }
  const prospects = [...proMap.values()].slice(0, 50);
  const withLists = new Set(); for (const k of byEvent.keys()) withLists.add(k.split("|")[0]);
  return Response.json({
    organiser: { url: org.inputUrl, name: org.name || org.inputUrl, cat: org.cat || "", events: mine.map(m => ({ name: m.name, date: m.date, exhibitors: (byEvent.get(m.key) || []).length })) },
    competing: competing.slice(0, 20), churn: churn.slice(0, 50), prospects,
    coverage: { eventsWithLists: mine.filter(m => (byEvent.get(m.key) || []).length).length, events: mine.length, scannedPeers: withLists.size - (withLists.has(org.inputUrl) ? 1 : 0) },
  });
}
// List organisers that have at least one event (for the picker).
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  if (b.action !== "watch") return Response.json({ error: "bad request" }, { status: 400 });
  const url = String(b.url || ""); if (!url) return Response.json({ error: "bad request" }, { status: 400 });
  await tab.add("App Views", ["kind", "name", "payload", "action", "at"], [["watch", url, String(b.note || "").slice(0, 200), "add", new Date().toISOString()]]);
  await logAct(req, { action: "update", area: "watch", target: url, detail: "watching for event and exhibitor changes" });
  return Response.json({ ok: true });
}
