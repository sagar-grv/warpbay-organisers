// Supabase adapter. Mirrors sheets.js so store.js can switch backends with STORAGE=supabase.
// Used only when SUPABASE_URL and SUPABASE_SERVICE_KEY are set; nothing here runs at import time.
const URL_ = () => process.env.SUPABASE_URL;
const KEY = () => process.env.SUPABASE_SERVICE_KEY;
const H = () => ({ apikey: KEY(), authorization: "Bearer " + KEY(), "content-type": "application/json" });
async function req(path, opt = {}) {
  const r = await fetch(URL_() + "/rest/v1/" + path, { ...opt, headers: { ...H(), ...(opt.headers || {}) } });
  if (!r.ok) throw new Error("supabase " + r.status + ": " + (await r.text()).slice(0, 200));
  const t = await r.text(); return t ? JSON.parse(t) : null;
}
// Paged read: first page also returns the total, the remaining pages are fetched in parallel.
const page = async (path, map) => {
  const sep = path.includes("?") ? "&" : "?";
  const r0 = await fetch(URL_() + "/rest/v1/" + path + sep + "offset=0&limit=1000", { headers: { ...H(), prefer: "count=exact" } });
  if (!r0.ok) throw new Error("supabase " + r0.status + ": " + (await r0.text()).slice(0, 200));
  const first = (await r0.json()) || []; const total = +((r0.headers.get("content-range") || "").split("/")[1]) || first.length;
  const offs = []; for (let o = 1000; o < total; o += 1000) offs.push(o);
  const out = [...first]; for (let i = 0; i < offs.length; i += 6) out.push(...(await Promise.all(offs.slice(i, i + 6).map(o => req(path + sep + "offset=" + o + "&limit=1000")))).flat().filter(Boolean));
  return out.map(map);
};

const fromDb = a => ({ inputUrl: a.input_url, status: a.status, scannedAt: a.scanned_at, name: a.name || "", url: a.url || "", org: a.org || "", type: a.type || "",
  email: { v: a.email_v || "", c: a.email_c || 0, src: "" }, phone: { v: a.phone_v || "", c: a.phone_c || 0, src: "" }, address: { v: a.address_v || "", c: a.address_c || 0, src: "" },
  events: { list: a.events || [], c: a.events_c || 0 }, overall: a.overall || 0, completeness: a.completeness || 0, description: a.description || "", error: a.error || "", ai: a.ai || "", assoc: !!a.assoc });
const toDb = r => ({ input_url: r.inputUrl, status: r.status, scanned_at: r.scannedAt || new Date().toISOString(), name: r.name || "", url: r.url || "", org: r.org || "", type: r.type || "", email_v: r.email?.v || "", email_c: r.email?.c || 0, phone_v: r.phone?.v || "", phone_c: r.phone?.c || 0, address_v: r.address?.v || "", address_c: r.address?.c || 0, events: r.events?.list || [], events_c: r.events?.c || 0, overall: r.overall || 0, completeness: r.completeness || 0, description: r.description || "", error: r.error || "", ai: r.ai || "", assoc: !!r.assoc });

export async function readRows() { return page("organisers?select=*&order=input_url", fromDb); }
export async function upsertRows(rows) {
  rows = [...new Map(rows.map(r => [r.inputUrl, r])).values()];
  for (let i = 0; i < rows.length; i += 500) await req("organisers?on_conflict=input_url", { method: "POST", headers: { prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(rows.slice(i, i + 500).map(toDb)) });
  return (await req("organisers?select=input_url&limit=100000") || []).length;
}
// Add new input URLs without touching what is already there (plain insert, no upsert semantics).
export async function addInputs(urls) {
  const have = new Set((await req("inputs?select=url&limit=100000") || []).map(a => (a.url || "").trim()));
  const fresh = [...new Set(urls.map(u => String(u || "").trim()))].filter(u => u && !have.has(u));
  for (let i = 0; i < fresh.length; i += 500) await req("inputs", { method: "POST", headers: { prefer: "return=minimal" }, body: JSON.stringify(fresh.slice(i, i + 500).map(u => ({ url: u }))) });
  return fresh.length;
}

export async function inputUrls() {
  const base = (await req("inputs?select=url&limit=100000") || []).map(a => (a.url || "").trim()).filter(u => /\./.test(u));
  const extra = await importedUrls().catch(() => []); const seen = new Set(base); return [...base, ...extra.filter(u => !seen.has(u))];
}

// Generic App* tab equivalents. Column order matches the sheets heads.
const TABS = { "App Views": ["views", ["kind", "name", "payload", "action", "at"]], "App Activity": ["activity", ["at", "user_name", "role", "action", "area", "target", "detail"]], "App Merges": ["merges", ["url", "kept_as", "snapshot", "at", "action"]], "App Settings": ["settings", ["key", "value", "at"]], "App Imports": ["imports", ["url", "name", "source", "at"]], "App Discovery": ["discovery", ["url", "name", "topic", "status", "source", "at"]], "App Outreach": ["outreach", ["url", "stage", "at", "note", "by"]], "App History": ["history", ["at", "input_url", "field", "old", "new"]], "App Edits": ["edits", ["input_url", "field", "value", "at"]], "App Events": ["events", ["organiser_url", "name", "date_text", "start_date", "city", "country", "source"]], "App Participants": ["participants", ["event_key", "company", "role", "source", "at"]], "App Jobs": ["jobs", ["job_id", "status", "depth", "conditions", "fields", "total", "name", "at"]], "App JobTasks": ["job_tasks", ["job_id", "url", "status", "attempts", "result", "error", "at"]], "App Geo": ["geo", ["address", "lat", "lon", "precision", "at"]], "App Users": ["users", ["email", "action", "by", "at"]], "App Qualify": ["qualify", ["url", "verdict", "why", "yes", "no", "domain", "upcoming", "upcoming_page", "detail", "at"]] };
const tabName = title => { const t = TABS[title]; if (!t) throw new Error("unknown tab " + title); return t; };
export async function readTab(title, head) {
  const [t, cols] = tabName(title);
  return page(t + "?select=id," + cols.join(",") + "&order=id", r => cols.map(c => r[c] ?? ""));
}
export async function appendTab(title, head, rows) {
  if (!rows.length) return; const [t, cols] = tabName(title);
  const objs = rows.map(a => Object.fromEntries(cols.map((c, i) => [c, a[i] ?? ""])));
  for (let i = 0; i < objs.length; i += 500) await req(t, { method: "POST", headers: { prefer: "return=minimal" }, body: JSON.stringify(objs.slice(i, i + 500)) });
}
// One-time sync helper: replace a tab's full contents (the sheet is the source of truth until cutover).
export async function replaceTab(title, head, rows) {
  const [t, cols] = tabName(title);
  await req(t + "?id=gte.0", { method: "DELETE", headers: { prefer: "return=minimal" } });
  await appendTab(title, head, rows);
}
export async function replaceInputs(urls) {
  await req("inputs?url=gte.", { method: "DELETE", headers: { prefer: "return=minimal" } });
  const objs = urls.map(u => ({ url: u }));
  for (let i = 0; i < objs.length; i += 500) await req("inputs", { method: "POST", headers: { prefer: "return=minimal" }, body: JSON.stringify(objs.slice(i, i + 500)) });
}
export async function importedUrls() { return (await readTab("App Imports", ["url", "name", "source", "at"])).map(a => (a[0] || "").trim()).filter(u => /\./.test(u)); }

export async function readEdits() {
  const m = {}; for (const [u, f, v] of await readTab("App Edits", ["input_url", "field", "value", "at"])) (m[u] = m[u] || {})[f] = v ?? ""; return m;
}
export async function addEdit(u, f, v) { await appendTab("App Edits", ["input_url", "field", "value", "at"], [[u, f, v, new Date().toISOString()]]); }
export async function addHistory(list) { if (list.length) await appendTab("App History", ["at", "input_url", "field", "old", "new"], list.map(h => [h.at, h.u, h.f, h.o, h.n])); }
export async function readHistory() {
  const rows = (await req("history?select=at,input_url,field,old,new&order=id.desc&limit=100")) || [];
  return rows.map(a => ({ at: a.at, u: a.input_url, f: a.field, o: a.old, n: a.new }));
}
