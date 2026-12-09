// One-time Sheets -> Supabase sync. Idempotent: tab tables are fully replaced, organisers upserted.
// Run: SHEET_ID=... GOOGLE_SERVICE_ACCOUNT_JSON=... SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node scripts/sync-supabase.mjs
import * as sheets from "../lib/sheets.js";
import * as db from "../lib/db.js";

const t0 = Date.now();
const rows = await sheets.readRows();
const nOrg = await db.upsertRows(rows);
console.log("organisers:", rows.length, "synced ->", nOrg);

const imp = await sheets.readTab("App Imports", ["url", "name", "source", "at"]);
const urls = await sheets.inputUrls();
await db.replaceInputs(urls.filter(u => !imp.some(a => (a[0] || "").trim() === u)));
console.log("inputs:", urls.length - imp.length, "imports:", imp.length);

const TABS = [["App Views", ["kind", "name", "payload", "action", "at"]], ["App Activity", ["at", "user", "role", "action", "area", "target", "detail"]], ["App Merges", ["url", "keptAs", "snapshot", "at", "action"]], ["App Settings", ["key", "value", "at"]], ["App Imports", ["url", "name", "source", "at"]], ["App Discovery", ["url", "name", "topic", "status", "source", "at"]], ["App Outreach", ["url", "stage", "at", "note", "by"]], ["App History", ["at", "inputUrl", "field", "old", "new"]], ["App Edits", ["inputUrl", "field", "value", "at"]]];
for (const [title, head] of TABS) {
  const t = await sheets.readTab(title, head);
  await db.replaceTab(title, head, t);
  console.log(title + ":", t.length);
}
console.log("done in", Date.now() - t0, "ms");
