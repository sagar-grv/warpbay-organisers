import { readRows, readEdits, applyEdits, getKeywords, inputUrls, tab, getIcp, setIcp } from "../../../lib/store.js";
import { derive } from "../../../lib/derive.js";
import { hostOf, regDomain } from "../../../lib/dupes.js";
import { score } from "../../../lib/icp.js";
import { logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
const DH = ["url", "name", "topic", "status", "source", "at"];
const OH = ["url", "stage", "at", "note", "by"];
const STAGES = ["contacted", "replied"];
// The lead pipeline. New = AI suggestions or scanned, not yet qualified. Scanning = added, not yet read.
// Qualified = scanned organiser. Contacted/Replied = outreach stages, stored in the App Outreach tab (latest per url wins).
let built = { t: 0, body: "", etag: "" };
export async function GET(req) {
  const inm = req?.headers?.get ? req.headers.get("if-none-match") : null;
  if (built.body && Date.now() - built.t < 20000) {
    if (inm && inm === built.etag) return new Response(null, { status: 304, headers: { etag: built.etag } });
    return new Response(built.body, { headers: { "content-type": "application/json", etag: built.etag, "cache-control": "private, max-age=0, must-revalidate" } });
  }
  const icp = await getIcp();
  const [raw, urls, discRaw, outRaw, ed, kw] = await Promise.all([readRows(), inputUrls(), tab.read("App Discovery", DH), tab.read("App Outreach", OH), readEdits(), getKeywords().catch(() => null)]);
  const K = kw || (await import("../../../lib/derive.js")).DEFAULT_KW;
  const rows = raw.map(r => derive(applyEdits(r, ed), K));
  const latest = new Map();
  for (const [u, stage, at, note, by] of outRaw) if (STAGES.includes(stage)) latest.set(u, { stage, at, note, by });
  const byUrl = new Map(rows.map(r => [r.inputUrl, r]));
  const leads = [];
  for (const r of rows) {
    if (r.status !== "ok" || r.org === "No") continue;
    const s = score(r, icp);
    const o = latest.get(r.inputUrl);
    leads.push({
      url: r.inputUrl, name: r.name || r.inputUrl.replace(/^https?:\/\//, ""), org: r.org || "", score: s.score, reasons: s.reasons, missing: s.missing,
      email: r.email?.v || "", phone: r.phone?.v || "", address: r.address?.v || "", events: (r.events?.list || []).slice(0, 6),
      stage: o ? o.stage : "qualified", note: o?.note || "", stageAt: o?.at || "",
      place: [r.loc?.city, r.loc?.country].filter(Boolean).join(", "), cat: r.cat || "", scannedAt: r.scannedAt || "",
    });
  }
  // Hide duplicate organisers: same website domain or same name, keep the best-scored one.
  leads.sort((a, b) => b.score - a.score);
  const seen = new Set(); const kept = new Map(); const dedup = [];
  for (const l of leads) {
    const h = hostOf(l.url || ""); const nk = (l.name || "").toLowerCase().replace(/[^a-z0-9]/g, ""); const keys = [h ? regDomain(h) : l.url, nk.length > 6 ? "n:" + nk : ""].filter(Boolean);
    const hit = keys.find(k => seen.has(k));
    if (hit) {
      // A hidden duplicate can carry outreach progress; move it onto the lead that stays visible.
      const k = kept.get(hit);
      if (k && k.stage === "qualified" && l.stage !== "qualified") { k.stage = l.stage; k.note = l.note; k.stageAt = l.stageAt; }
      continue;
    }
    keys.forEach(k => { seen.add(k); kept.set(k, l); }); dedup.push(l);
  }
  const scanning = urls.filter(u => !byUrl.has(u)).map(u => ({ url: u, name: u.replace(/^https?:\/\//, ""), stage: "scanning", score: null, reasons: ["Added to the scan list"], missing: [], email: "", phone: "", events: [], note: "" }));
  const fresh = discRaw.map(([url, name, topic, status, , at]) => ({ url, name, topic, status, at })).filter(d => d.status === "candidate" && !byUrl.has(d.url))
    .map(d => ({ url: d.url, name: d.name || d.url.replace(/^https?:\/\//, ""), topic: d.topic || "", stage: "new", score: null, reasons: d.topic ? ["Suggested by AI search: " + d.topic] : [], missing: [], email: "", phone: "", events: [], note: "", at: d.at }));
  const body = JSON.stringify({ icp, stages: ["new", "scanning", "qualified", "contacted", "replied"], leads: [...dedup, ...scanning, ...fresh] });
  built = { t: Date.now(), body, etag: '"' + body.length.toString(16) + "-" + String(Date.now()).slice(-6) + '"' };
  return new Response(built.body, { headers: { "content-type": "application/json", etag: built.etag, "cache-control": "private, max-age=0, must-revalidate" } });
}
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  if (b.icp && typeof b.icp === "object") {
    const cur = await getIcp(); const next = { ...cur };
    for (const k of ["wOrg", "wEvents", "wEmail", "wPhone", "wAddress", "wQuality"]) if (Number.isFinite(+b.icp[k])) next[k] = Math.max(0, Math.min(100, Math.round(+b.icp[k])));
    for (const k of ["requireEvents", "requireEmail"]) if (k in b.icp) next[k] = !!b.icp[k];
    await setIcp(next); await logAct(req, { action: "update", area: "leads", target: "ICP criteria", detail: "updated the lead scoring weights" });
    return Response.json({ ok: true, icp: next });
  }
  const u = String(b.url || ""), stage = String(b.stage || "");
  if (!u || !STAGES.includes(stage)) return Response.json({ error: "bad request" }, { status: 400 });
  await tab.add("App Outreach", OH, [[u, stage, new Date().toISOString(), String(b.note || "").slice(0, 300), String(b.by || "").slice(0, 120)]]);
  await logAct(req, { action: "update", area: "leads", target: u, detail: "moved to " + stage + (b.note ? ": " + String(b.note).slice(0, 200) : "") });
  return Response.json({ ok: true });
}
