// Storage adapter. "file" is for local dev/tests. The Google Sheets adapter plugs in here once Sagar confirms storage.
import fs from "fs";
import * as sheets from "./sheets.js";
const hasSheets = () => !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON && !!process.env.SHEET_ID;
const FILE = process.env.STORE_FILE || "/tmp/warpbay-store.json";
export async function readRows() {
  if (hasSheets()) return sheets.readRows(); try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return []; } }
export async function upsertRows(rows) {
  if (hasSheets()) return sheets.upsertRows(rows);
  const cur = await readRows(); const idx = new Map(cur.map((r, i) => [r.inputUrl, i]));
  for (const r of rows) { if (idx.has(r.inputUrl)) cur[idx.get(r.inputUrl)] = r; else { idx.set(r.inputUrl, cur.length); cur.push(r); } }
  fs.writeFileSync(FILE, JSON.stringify(cur)); return cur.length;
}
export async function inputUrls() {
  if (hasSheets()) { if (!globalThis.__urls || Date.now() - globalThis.__urls.t > 600000) globalThis.__urls = { t: Date.now(), v: await sheets.inputUrls() }; return globalThis.__urls.v; }
  const f = process.env.URLS_FILE; if (!f) return [];
  return fs.readFileSync(f, "utf8").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}
let ec = { t: 0, v: {} };
export async function readEdits() { if (!hasSheets()) return {}; if (Date.now() - ec.t > 20000) ec = { t: Date.now(), v: await sheets.readEdits() }; return ec.v; }
export async function addEdit(u, f, v) { if (!hasSheets()) return; await sheets.addEdit(u, f, v); ec.t = 0; }
export async function addHistory(l) { if (hasSheets()) await sheets.addHistory(l); }
export async function readHistory() { return hasSheets() ? sheets.readHistory() : []; }
export const applyEdits = (r, e) => { const x = e?.[r.inputUrl]; const base = r.status === "ok" && r.org === "Yes" && !(r.events?.list || []).length && !(x && "org" in x) ? { ...r, org: "Maybe", orgNote: "No upcoming event found on the site, so capped at Maybe" } : r; if (!x) return base; const o = { ...base }; for (const f of ["email", "phone", "address"]) if (f in x) o[f] = { v: x[f], c: x[f] ? 100 : 0, src: "edited" }; if ("org" in x) o.org = x.org; if ("reviewed" in x) o.reviewed = x.reviewed === "1"; if ("bookmark" in x) o.bookmarked = x.bookmark === "1"; o.edited = Object.keys(x).filter(k => k !== "reviewed" && k !== "bookmark"); return o; };

export async function addImports(urls, source) {
  if (!hasSheets()) return { added: 0 };
  const have = new Set(await sheets.inputUrls()); const fresh = [...new Set(urls)].filter(u => !have.has(u));
  await sheets.appendTab("App Imports", ["url", "name", "source", "at"], fresh.map(u => [u, "", source, new Date().toISOString()])); globalThis.__urls = null;
  return { added: fresh.length, skipped: urls.length - fresh.length };
}
export const tab = { read: (t, h) => hasSheets() ? sheets.readTab(t, h) : [], add: (t, h, r) => hasSheets() ? sheets.appendTab(t, h, r) : null };
const SH = ["key", "value", "at"];
export async function getSchedule() { let v = { every: "off" }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "schedule") { try { v = JSON.parse(val); } catch {} } return v; }
export async function setSchedule(v) { await tab.add("App Settings", SH, [["schedule", JSON.stringify(v), new Date().toISOString()]]); }
export const DAYS = { daily: 1, weekly: 7, monthly: 30 };

import { DEFAULT_KW } from "./derive.js";
let kc = { t: 0, v: null };
export async function getKeywords() { if (kc.v && Date.now() - kc.t < 60000) return kc.v; let v = { ...DEFAULT_KW }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "keywords") { try { v = JSON.parse(val); } catch {} } kc = { t: Date.now(), v }; return v; }
export async function setKeywords(v) { await tab.add("App Settings", SH, [["keywords", JSON.stringify(v), new Date().toISOString()]]); kc = { t: Date.now(), v }; }

export async function getAutopilot() { let v = { links: true, pdf: true, img: true, yt: true }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "autopilot") { try { v = { ...v, ...JSON.parse(val) }; } catch {} } return v; }
export async function setAutopilot(v) { await tab.add("App Settings", SH, [["autopilot", JSON.stringify({ links: !!v.links, pdf: !!v.pdf, img: !!v.img, yt: !!v.yt }), new Date().toISOString()]]); }
