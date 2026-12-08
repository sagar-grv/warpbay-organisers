import { derive } from "../../../lib/derive.js";
import { readRows, inputUrls, readEdits, applyEdits, getKeywords } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
let cache = { t: 0, n: 0 };
export async function GET(req) {
  const since = new URL(req.url).searchParams.get("since") || ""; const snap = new Date(Date.now() - 5000).toISOString();
  const [ed, raw, kw] = await Promise.all([readEdits(), readRows(), getKeywords().catch(() => null)]); const K = kw || (await import("../../../lib/derive.js")).DEFAULT_KW; const rows = raw.map(r => derive(applyEdits(r, ed), K)); const edAt = since && Object.keys(ed).length ? "" : "";
  if (Date.now() - cache.t > 300000) cache = { t: Date.now(), n: (await inputUrls()).length };
  return Response.json({ total: cache.n, done: rows.length, rows: since ? rows.filter(r => (r.scannedAt || "") > since || r.edited || r.reviewed || r.bookmarked) : rows, now: snap });
}
