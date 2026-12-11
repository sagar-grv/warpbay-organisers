// Storage adapter. "file" is for local dev/tests. The Google Sheets adapter plugs in here once Sagar confirms storage.
import fs from "fs";
import * as sheets from "./sheets.js";
import * as db from "./db.js";
import { unionEvents } from "./dupes.js";
const hasSheets = () => !!process.env.GOOGLE_SERVICE_ACCOUNT_JSON && !!process.env.SHEET_ID;
const useDb = () => process.env.STORAGE === "supabase" && !!process.env.SUPABASE_URL && !!process.env.SUPABASE_SERVICE_KEY;
const store2 = () => useDb() ? db : sheets;
const hasStore = () => hasSheets() || useDb();
const FILE = process.env.STORE_FILE || "/tmp/warpbay-store.json";
let rc = { t: 0, v: null, p: null };
async function rawRows() {
  return rawRowsInner();
}
async function rawRowsInner() {
  if (hasStore()) { if (rc.v && Date.now() - rc.t < 5000) return rc.v; if (!rc.p) rc.p = store2().readRows().then(v => { rc = { t: Date.now(), v, p: null }; return v; }, e => { rc.p = null; throw e; }); return rc.p; } try { return JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return []; } }
const MH = ["url", "keptAs", "snapshot", "at", "action"];
let mc = { t: 0, v: null };
// Merges: a removed row is hidden from the app (its sheet row stays). Latest action per url wins.
export const readRawRows = () => rawRows();
export async function readMerges() {
  if (!hasStore()) return { merged: new Map(), separate: new Set() };
  if (mc.v && Date.now() - mc.t < 15000) return mc.v;
  const merged = new Map(), separate = new Set(); const raw = await tab.read("App Merges", MH);
  for (const [u, keep, snap, at, act] of raw) { if (act === "merged") merged.set(u, { keep, snap, at }); else if (act === "hidden") merged.set(u, { keep: u, snap, at, hidden: true }); else if (act === "undone") merged.delete(u); else if (act === "separate") separate.add(u); else if (act === "unseparate") separate.delete(u); }
  mc = { t: Date.now(), v: { merged, separate, raw } }; return mc.v;
}
export const bustMerges = () => { mc.t = 0; };
const finalKeep = (m, u) => { let n = 0; while (m.has(u) && n++ < 20) u = m.get(u).keep; return u; };
export async function readRows() {
  const rows = await rawRows(); if (!hasStore()) return rows;
  const { merged } = await readMerges().catch(() => ({ merged: new Map() })); if (!merged.size) return rows;
  const by = new Map(rows.map(r => [r.inputUrl, r])); const extra = new Map();
  for (const u of merged.keys()) { const src = by.get(u); const k = finalKeep(merged, u); if (src && k !== u) extra.set(k, unionEvents(extra.get(k) || [], src.events?.list || [])); }
  return rows.filter(r => !merged.has(r.inputUrl)).map(r => extra.has(r.inputUrl) ? { ...r, events: { ...(r.events || {}), list: unionEvents(r.events?.list || [], extra.get(r.inputUrl)) } } : r);
}
export async function upsertRows(rows) {
  if (hasStore()) { rc.t = 0; const n = await store2().upsertRows(rows); rc.t = 0; return n; }
  const cur = await readRows(); const idx = new Map(cur.map((r, i) => [r.inputUrl, i]));
  for (const r of rows) { if (idx.has(r.inputUrl)) cur[idx.get(r.inputUrl)] = r; else { idx.set(r.inputUrl, cur.length); cur.push(r); } }
  fs.writeFileSync(FILE, JSON.stringify(cur)); return cur.length;
}
export async function inputUrls() {
  if (hasStore()) { if (!globalThis.__urls || Date.now() - globalThis.__urls.t > 600000) globalThis.__urls = { t: Date.now(), v: await store2().inputUrls() }; const { merged } = await readMerges().catch(() => ({ merged: new Map() })); return merged.size ? globalThis.__urls.v.filter(u => !merged.has(u)) : globalThis.__urls.v; }
  const f = process.env.URLS_FILE; if (!f) return [];
  return fs.readFileSync(f, "utf8").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}
let ec = { t: 0, v: {} };
export async function readEdits() { if (!hasStore()) return {}; if (Date.now() - ec.t > 20000) ec = { t: Date.now(), v: await store2().readEdits() }; return ec.v; }
export async function addEdit(u, f, v) { if (!hasStore()) return; await store2().addEdit(u, f, v); ec.t = 0; }
export async function addHistory(l) { if (hasStore()) await store2().addHistory(l); }
export async function readHistory() { return hasStore() ? store2().readHistory() : []; }
export const applyEdits = (r, e) => { const x = e?.[r.inputUrl]; const base = r.status === "ok" && r.org === "Yes" && !(r.events?.list || []).length && !(x && "org" in x) ? { ...r, org: "Maybe", orgNote: "No upcoming event found on the site, so capped at Maybe" } : r; if (!x) return base; const o = { ...base }; for (const f of ["email", "phone", "address"]) if (f in x) o[f] = { v: x[f], c: x[f] ? 100 : 0, src: "edited" }; if ("org" in x) o.org = x.org; if ("name" in x && x.name) o.name = x.name; if ("reviewed" in x) o.reviewed = x.reviewed === "1"; if ("bookmark" in x) o.bookmarked = x.bookmark === "1"; o.edited = Object.keys(x).filter(k => k !== "reviewed" && k !== "bookmark"); return o; };

// Job results land in the same store the Research list reads, so a screening job is never invisible.
export async function addInputs(urls) {
  if (!urls.length) return 0;
  if (useDb()) { const n = await db.addInputs(urls); globalThis.__urls = null; return n; }
  if (hasSheets()) { const have = new Set(await sheets.inputUrls()); const fresh = [...new Set(urls)].filter(u => !have.has(u)); if (fresh.length) await sheets.appendTab("App Imports", ["url", "name", "source", "at"], fresh.map(u => [u, "", "job", new Date().toISOString()])); globalThis.__urls = null; return fresh.length; }
  return 0;
}

export async function addImports(urls, source) {
  // Supabase backend: imports go into the same inputs list the research store reads.
  if (useDb()) { const have = new Set(await inputUrls()); const fresh = [...new Set(urls)].filter(u => !have.has(u)); if (fresh.length) await db.addInputs(fresh); globalThis.__urls = null; return { added: fresh.length, skipped: urls.length - fresh.length }; }
  if (!hasSheets()) return { added: 0 };
  const have = new Set(await sheets.inputUrls()); const fresh = [...new Set(urls)].filter(u => !have.has(u));
  await sheets.appendTab("App Imports", ["url", "name", "source", "at"], fresh.map(u => [u, "", source, new Date().toISOString()])); globalThis.__urls = null;
  return { added: fresh.length, skipped: urls.length - fresh.length };
}
// File mode keeps App* tab data in a sidecar JSON (local dev/previews only).
const TABS_FILE = process.env.TABS_FILE || "/tmp/warpbay-tabs.json";
let tabsC = null;
function loadTabs() { if (!tabsC) { try { tabsC = JSON.parse(fs.readFileSync(TABS_FILE, "utf8")); } catch { tabsC = {}; } } return tabsC; }
function saveTabs() { try { fs.writeFileSync(TABS_FILE, JSON.stringify(tabsC)); } catch {} }
export const tab = { read: (t, h) => hasStore() ? store2().readTab(t, h) : (loadTabs()[t] || []), add: (t, h, r) => { if (hasStore()) return store2().appendTab(t, h, r); loadTabs(); tabsC[t] = [...(tabsC[t] || []), ...r]; saveTabs(); } };
const SH = ["key", "value", "at"];
export async function getSchedule() { let v = { every: "off" }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "schedule") { try { v = JSON.parse(val); } catch {} } return v; }
export async function setSchedule(v) { await tab.add("App Settings", SH, [["schedule", JSON.stringify(v), new Date().toISOString()]]); }
export const DAYS = { daily: 1, weekly: 7, monthly: 30 };

import { DEFAULT_KW } from "./derive.js";
let kc = { t: 0, v: null };
export async function getKeywords() { if (kc.v && Date.now() - kc.t < 60000) return kc.v; let v = { ...DEFAULT_KW }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "keywords") { try { v = JSON.parse(val); } catch {} } kc = { t: Date.now(), v }; return v; }
export async function setKeywords(v) { await tab.add("App Settings", SH, [["keywords", JSON.stringify(v), new Date().toISOString()]]); kc = { t: Date.now(), v }; }

let icpC = { t: 0, v: null };
export async function getIcp() { if (icpC.v && Date.now() - icpC.t < 60000) return icpC.v; const { DEFAULT_ICP } = await import("./icp.js"); let v = { ...DEFAULT_ICP }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "icp") { try { v = { ...v, ...JSON.parse(val) }; } catch {} } icpC = { t: Date.now(), v }; return v; }
export async function setIcp(v) { await tab.add("App Settings", SH, [["icp", JSON.stringify(v), new Date().toISOString()]]); icpC = { t: Date.now(), v }; }

export async function getAutopilot() { let v = { links: true, pdf: true, img: true, yt: true }; for (const [k, val] of await tab.read("App Settings", SH)) if (k === "autopilot") { try { v = { ...v, ...JSON.parse(val) }; } catch {} } return v; }
export async function setAutopilot(v) { await tab.add("App Settings", SH, [["autopilot", JSON.stringify({ links: !!v.links, pdf: !!v.pdf, img: !!v.img, yt: !!v.yt }), new Date().toISOString()]]); }

// Best-effort lookups from the in-memory caches (never hit the sheet) used by the activity log.
export const peekRow = u => (rc.v || []).find(r => r.inputUrl === u) || null;
export const peekOld = (u, f) => { const e = ec.v?.[u]; if (e && f in e) return String(e[f] ?? ""); const r = peekRow(u); if (!r) return ""; return f === "org" ? String(r.org || "") : f === "bookmark" || f === "reviewed" ? "" : String(r[f]?.v || ""); };
