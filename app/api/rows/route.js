import { derive } from "../../../lib/derive.js";
import { readRows, inputUrls, readEdits, applyEdits, getKeywords } from "../../../lib/store.js";
export const dynamic = "force-dynamic";
let cache = { t: 0, n: 0 };
// Derived rows cost real CPU (8k rows scored per request). Keep the built list for a short while and
// let the browser revalidate with an ETag, so refreshes and tab switches cost nothing.
let built = { t: 0, body: "", etag: "" };
export async function GET(req) {
  const since = new URL(req.url).searchParams.get("since") || ""; const snap = new Date(Date.now() - 5000).toISOString();
  if (!built.body || Date.now() - built.t > 20000 || since) {
    const [ed, raw, kw] = await Promise.all([readEdits(), readRows(), getKeywords().catch(() => null)]); const K = kw || (await import("../../../lib/derive.js")).DEFAULT_KW; const rows = raw.map(r => derive(applyEdits(r, ed), K)); const edAt = since && Object.keys(ed).length ? "" : "";
    if (Date.now() - cache.t > 300000) cache = { t: Date.now(), n: (await inputUrls()).length };
    const body = JSON.stringify({ total: cache.n, done: rows.length, rows: since ? rows.filter(r => (r.scannedAt || "") > since || r.edited || r.reviewed || r.bookmarked) : rows, now: snap });
    built = { t: Date.now(), body, etag: '"' + body.length.toString(16) + "-" + built.t.toString(36) + '"' };
  }
  const inm = req.headers.get("if-none-match");
  if (inm && inm === built.etag) return new Response(null, { status: 304, headers: { etag: built.etag } });
  return new Response(built.body, { headers: { "content-type": "application/json", etag: built.etag, "cache-control": "private, max-age=0, must-revalidate" } });
}
