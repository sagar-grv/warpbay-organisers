import { addImports } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
const clean = u => { u = String(u || "").trim().replace(/^<|>$/g, ""); if (!u || /\s/.test(u) || !/\./.test(u)) return ""; if (!/^https?:\/\//i.test(u)) u = "https://" + u; try { const x = new URL(u); if (/^(localhost|\[.*\]|\d+\.\d+\.\d+\.\d+)$/i.test(x.hostname) || /\.(local|internal)$/i.test(x.hostname)) return ""; return x.protocol.startsWith("http") ? x.origin + (x.pathname === "/" ? "" : x.pathname) : ""; } catch { return ""; } };
export async function POST(req) {
  const b = await req.json().catch(() => ({}));
  const urls = (b.urls || []).slice(0, 2000).map(clean).filter(Boolean);
  if (!urls.length) return Response.json({ error: "No valid website addresses found in that column" }, { status: 400 });
  const r = await addImports(urls, String(b.source || "csv").slice(0, 80));
  return Response.json({ valid: urls.length, ...r });
}
