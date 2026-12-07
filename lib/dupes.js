// Duplicate detection shared by the server and the page. Pure functions, no I/O.
const SL = new Set(["co", "com", "org", "net", "gov", "edu", "ac", "nic", "res", "ind", "firm", "gen"]);
export const hostOf = u => { try { return new URL(/^https?:/i.test(u) ? u : "http://" + u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
export const regDomain = h => { const p = h.split("."); if (p.length <= 2) return h; return p[p.length - 1].length === 2 && SL.has(p[p.length - 2]) ? p.slice(-3).join(".") : p.slice(-2).join("."); };
const nameKey = r => (r.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const GENERIC = new Set(["companyportal", "homepage", "welcometo", "untitled"]);
export function groupDupes(rows, separate = new Set(), imported = new Set()) {
  const rs = rows.filter(r => r && r.inputUrl && !separate.has(r.inputUrl)); const par = rs.map((_, i) => i); const find = i => par[i] === i ? i : (par[i] = find(par[i]));
  const kinds = new Map(); const add = (k, i, kind) => { if (!k) return; const key = kind + k; if (!kinds.has(key)) kinds.set(key, []); kinds.get(key).push(i); };
  rs.forEach((r, i) => { const hs = new Set([hostOf(r.inputUrl), hostOf(r.url || "")].filter(Boolean)); hs.forEach(h => { add(h, i, "h:"); add(regDomain(h), i, "d:"); }); const n = nameKey(r); if (n.length > 6 && !GENERIC.has(n)) add(n, i, "n:"); });
  for (const [, l] of kinds) for (let j = 1; j < l.length; j++) par[find(l[j])] = find(l[0]);
  const comp = new Map(); rs.forEach((r, i) => { const c = find(i); if (!comp.has(c)) comp.set(c, []); comp.get(c).push(i); });
  const out = [];
  for (const idx of comp.values()) {
    if (idx.length < 2) continue; const set = new Set(idx); const reasons = new Set();
    for (const [k, l] of kinds) { const inn = new Set(l.filter(i => set.has(i))); if (inn.size > 1) reasons.add(k.startsWith("h:") ? "Same website" : k.startsWith("n:") ? "Same name" : "Same company domain"); }
    const order = ["Same website", "Same name", "Same company domain"];
    const members = idx.map(i => rs[i]).sort((a, b) => (b.status === "ok") - (a.status === "ok") || (b.overall || 0) - (a.overall || 0) || (b.completeness || 0) - (a.completeness || 0) || imported.has(a.inputUrl) - imported.has(b.inputUrl));
    out.push({ id: members.map(m => m.inputUrl).sort()[0], reasons: order.filter(o => reasons.has(o)), members });
  }
  const rk = g => g.reasons[0] === "Same website" ? 0 : g.reasons[0] === "Same name" ? 1 : 2; return out.sort((a, b) => rk(a) - rk(b));
}
export const evKey = e => ((e.v || "") + "|" + (e.date || "")).toLowerCase().replace(/\s+/g, " ").trim();
export function unionEvents(a = [], b = []) { const seen = new Set(a.map(evKey)); const out = [...a]; for (const e of b) { const k = evKey(e); if (!seen.has(k)) { seen.add(k); out.push(e); } } return out; }
