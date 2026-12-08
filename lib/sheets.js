// Google Sheets adapter. Reads input URLs from "Clean Data " and keeps results in the tab "App Organisers" of the same (duplicate) sheet.
import { google } from "googleapis";
const SHEET_ID = process.env.SHEET_ID;
const OUT = "App Organisers";
const IN = "Clean Data ";
const HEAD = ["inputUrl", "status", "scannedAt", "name", "url", "org", "type", "email", "emailConf", "phone", "phoneConf", "address", "addressConf", "events", "eventsConf", "overall", "completeness", "description", "error", "ai", "assoc"];
// Retry only idempotent calls. Appends are POSTs and a retried append would duplicate rows, so POST is excluded on purpose.
google.options({ retryConfig: { retry: 3, retryDelay: 2500, httpMethodsToRetry: ["GET", "PUT"], statusCodesToRetry: [[429, 429], [500, 599]] } });
function client() {
  const creds = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  return google.sheets({ version: "v4", auth: new google.auth.GoogleAuth({ credentials: creds, scopes: ["https://www.googleapis.com/auth/spreadsheets"] }) });
}
let tabOk = false;
async function ensureTab(s) {
  if (tabOk) return; tabOk = true;
  try { await s.spreadsheets.values.update({ spreadsheetId: SHEET_ID, range: `'${OUT}'!T1:U1`, valueInputOption: "RAW", requestBody: { values: [["ai", "assoc"]] } }); } catch {}
  const meta = await s.spreadsheets.get({ spreadsheetId: SHEET_ID, fields: "sheets.properties.title" });
  if (!meta.data.sheets.some(x => x.properties.title === OUT)) {
    await s.spreadsheets.batchUpdate({ spreadsheetId: SHEET_ID, requestBody: { requests: [{ addSheet: { properties: { title: OUT } } }] } });
    await s.spreadsheets.values.update({ spreadsheetId: SHEET_ID, range: `'${OUT}'!A1`, valueInputOption: "RAW", requestBody: { values: [HEAD] } });
  }
}
const toRow = r => [r.inputUrl, r.status, r.scannedAt || new Date().toISOString(), r.name || "", r.url || "", r.org || "", r.type || "", r.email?.v || "", r.email?.c || 0, r.phone?.v || "", r.phone?.c || 0, r.address?.v || "", r.address?.c || 0, JSON.stringify(r.events?.list || []), r.events?.c || 0, r.overall || 0, r.completeness || 0, r.description || "", r.error || "", r.ai || "", r.assoc ? "1" : ""];
const fromRow = a => ({ inputUrl: a[0], status: a[1], scannedAt: a[2], name: a[3], url: a[4], org: a[5], type: a[6],
  email: { v: a[7] || "", c: +a[8] || 0, src: "" }, phone: { v: a[9] || "", c: +a[10] || 0, src: "" }, address: { v: a[11] || "", c: +a[12] || 0, src: "" },
  events: { list: (() => { try { return JSON.parse(a[13] || "[]"); } catch { return []; } })(), c: +a[14] || 0 }, overall: +a[15] || 0, completeness: +a[16] || 0, description: a[17] || "", error: a[18] || "", ai: a[19] || "", assoc: a[20] === "1" });
export async function readRows() {
  const s = client(); await ensureTab(s);
  const r = await s.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: `'${OUT}'!A2:U` });
  return (r.data.values || []).map(fromRow);
}
export async function upsertRows(rows) {
  rows = [...new Map(rows.map(r => [r.inputUrl, r])).values()];
  const s = client(); await ensureTab(s);
  const cur = await s.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: `'${OUT}'!A2:A` });
  const idx = new Map((cur.data.values || []).map((v, i) => [v[0], i + 2]));
  const upd = [], add = [];
  for (const r of rows) (idx.has(r.inputUrl) ? upd.push({ range: `'${OUT}'!A${idx.get(r.inputUrl)}`, values: [toRow(r)] }) : add.push(toRow(r)));
  if (upd.length) await s.spreadsheets.values.batchUpdate({ spreadsheetId: SHEET_ID, requestBody: { valueInputOption: "RAW", data: upd } });
  if (add.length) await s.spreadsheets.values.append({ spreadsheetId: SHEET_ID, range: `'${OUT}'!A1`, valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: add } });
  return (cur.data.values || []).length + add.length;
}
export async function inputUrls() {
  const s = client();
  const r = await s.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: `'${IN}'!A2:C` });
  const base = (r.data.values || []).map(a => (a[2] || a[1] || "").trim()).filter(u => /\./.test(u));
  const extra = await importedUrls().catch(() => []); const seen = new Set(base); return [...base, ...extra.filter(u => !seen.has(u))];
}

// Edits (human corrections, survive re-scans) and history (what changed between scans).
async function ensureTab2(s, title, head) {
  globalThis.__tabs = globalThis.__tabs || {}; if (globalThis.__tabs[title]) return; globalThis.__tabs[title] = true;
  const meta = await s.spreadsheets.get({ spreadsheetId: SHEET_ID, fields: "sheets.properties.title" });
  if (!meta.data.sheets.some(x => x.properties.title === title)) {
    await s.spreadsheets.batchUpdate({ spreadsheetId: SHEET_ID, requestBody: { requests: [{ addSheet: { properties: { title } } }] } });
    await s.spreadsheets.values.update({ spreadsheetId: SHEET_ID, range: `'${title}'!A1`, valueInputOption: "RAW", requestBody: { values: [head] } });
  }
}
export async function readEdits() {
  const s = client(); await ensureTab2(s, "App Edits", ["inputUrl", "field", "value", "at"]);
  const r = await s.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: "'App Edits'!A2:D" });
  const m = {}; for (const [u, f, v] of r.data.values || []) (m[u] = m[u] || {})[f] = v ?? ""; return m;
}
export async function addEdit(u, f, v) {
  const s = client(); await ensureTab2(s, "App Edits", ["inputUrl", "field", "value", "at"]);
  await s.spreadsheets.values.append({ spreadsheetId: SHEET_ID, range: "'App Edits'!A1", valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: [[u, f, v, new Date().toISOString()]] } });
}
export async function addHistory(list) {
  if (!list.length) return; const s = client(); await ensureTab2(s, "App History", ["at", "inputUrl", "field", "old", "new"]);
  await s.spreadsheets.values.append({ spreadsheetId: SHEET_ID, range: "'App History'!A1", valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: list.map(h => [h.at, h.u, h.f, h.o, h.n]) } });
}
export async function readHistory() {
  const s = client(); await ensureTab2(s, "App History", ["at", "inputUrl", "field", "old", "new"]);
  const r = await s.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: "'App History'!A2:E" });
  return (r.data.values || []).slice(-100).reverse().map(a => ({ at: a[0], u: a[1], f: a[2], o: a[3], n: a[4] }));
}

// Generic App* tab helpers (imports, views, settings, discovery). Only App tabs are ever written.
export async function readTab(title, head) {
  const s = client(); await ensureTab2(s, title, head);
  const r = await s.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: `'${title}'!A2:${String.fromCharCode(64 + head.length)}` });
  return r.data.values || [];
}
export async function appendTab(title, head, rows) {
  if (!rows.length) return; const s = client(); await ensureTab2(s, title, head);
  await s.spreadsheets.values.append({ spreadsheetId: SHEET_ID, range: `'${title}'!A1`, valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: rows } });
}
export async function importedUrls() { return (await readTab("App Imports", ["url", "name", "source", "at"])).map(a => (a[0] || "").trim()).filter(u => /\./.test(u)); }
