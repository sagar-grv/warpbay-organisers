import { readRows, inputUrls, readEdits, applyEdits } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
let cache = { t: 0, n: 0 };
export async function GET(req) {
  const since = new URL(req.url).searchParams.get("since") || ""; const snap = new Date(Date.now() - 5000).toISOString();
  const [ed, raw] = await Promise.all([readEdits(), readRows()]); const rows = raw.map(r => applyEdits(r, ed)); const edAt = since && Object.keys(ed).length ? "" : "";
  if (Date.now() - cache.t > 300000) cache = { t: Date.now(), n: (await inputUrls()).length };
  return Response.json({ total: cache.n, done: rows.length, rows: since ? rows.filter(r => (r.scannedAt || "") > since || r.edited || r.reviewed || r.bookmarked) : rows, now: snap });
}
