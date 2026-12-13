import { tab } from "../../../lib/store.js";
import { guard } from "../../../lib/mutate.js";
import { logAct } from "../../../lib/activity.js";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const H = ["address", "lat", "lon", "precision", "at"];
// The geo cache is a convenience: if the store cannot answer, the map should come back
// empty rather than 500. Missing rows simply mean "not geocoded yet".
const get = async () => { const m = {}; for (const [a, la, lo, p] of await tab.read("App Geo", H)) m[a] = [+la, +lo, p]; return m; };
export async function GET() { const geo = await get().catch(() => ({})); return Response.json({ geo }); }
const nom = async q => { const r = await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(q), { headers: { "User-Agent": "WarpBay-organiser-tool/1.0 (internship project)" } }); if (!r.ok) throw new Error("geocoder " + r.status); const j = await r.json(); return j[0] ? [+j[0].lat, +j[0].lon] : null; };
// Geocodes up to 40 not-yet-cached addresses per call (1 request per second, OpenStreetMap Nominatim usage policy). Results are cached in tab App Geo.
export async function POST(req) {
  const bad = await guard(req); if (bad) return bad;
  const b = await req.json().catch(() => ({})); const have = await get(); const t0 = Date.now(); const out = [];
  const todo = [...new Set((b.addresses || []).map(a => String(a).slice(0, 300)))].filter(a => a && !(a in have)).slice(0, 10);
  for (const a of todo) {
    if (Date.now() - t0 > 45000) break;
    let hit = null, prec = "";
    try { hit = await nom(a); prec = "address"; if (!hit) { await new Promise(r => setTimeout(r, 1100)); const parts = a.split(",").map(x => x.trim()).filter(Boolean); if (parts.length > 2) { hit = await nom(parts.slice(-3).join(", ")); prec = "area"; } } } catch { break; }
    out.push([a, hit ? hit[0] : "", hit ? hit[1] : "", hit ? prec : "none", new Date().toISOString()]);
    await new Promise(r => setTimeout(r, 1100));
  }
  await tab.add("App Geo", H, out).catch(() => {});
  if (out.length) await logAct(req, { action: "update", area: "map", target: "geocode cache", detail: out.length + " addresses geocoded" });
  return Response.json({ done: out.length, remaining: Math.max(0, [...new Set((b.addresses || []))].filter(a => a && !(a in have)).length - out.length) });
}
