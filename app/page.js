"use client";
import Importer from "./Importer";
import Access from "./Access";
import Discover from "./Discover";
import MapView from "./MapView";
import { useEffect, useMemo, useRef, useState } from "react";
const col = c => c >= 75 ? "var(--hi)" : c >= 50 ? "var(--mid)" : "var(--lo)";
const Ring = ({ c }) => { const r = 19, L = 2 * Math.PI * r; return <div className="ring" title={c ? "Confidence " + c + " of 100" : "No data"}><svg width="46" height="46"><circle cx="23" cy="23" r={r} fill="none" stroke="var(--soft)" strokeWidth="4" /><circle cx="23" cy="23" r={r} fill="none" stroke={col(c)} strokeWidth="4" strokeLinecap="round" strokeDasharray={L} strokeDashoffset={L * (1 - c / 100)} style={{ transition: "stroke-dashoffset .8s" }} /></svg><b>{c || "-"}</b></div>; };
const Mark = () => <svg width="26" height="26" viewBox="0 0 26 26" fill="none"><rect x="1" y="1" width="24" height="24" rx="7" stroke="currentColor" strokeWidth="1.6" /><path d="M6 17l4-8 3 5 2-3 5 6" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /><circle cx="19" cy="8" r="1.6" fill="var(--accent)" /></svg>;
const Empty = () => <svg width="120" height="80" viewBox="0 0 120 80" fill="none" stroke="currentColor" strokeWidth="1.3"><rect x="14" y="14" width="92" height="56" rx="8" strokeDasharray="3 4" /><path d="M14 30h92" /><circle cx="24" cy="22" r="2" fill="var(--accent)" stroke="none" /><path d="M30 46h30M30 55h50" strokeLinecap="round" /><path d="M84 42l8 8-8 8" stroke="var(--accent)" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Seg = ({ v, set, opts }) => <div className="seg">{opts.map(([k, t]) => <button key={k} className={v === k ? "on" : ""} onClick={() => set(k)}>{t}</button>)}</div>;
const Bars = ({ title, data, wide }) => { const mx = Math.max(1, ...data.map(d => d[1])); return <div className={"card" + (wide ? " wide" : "")}><h3>{title}</h3><div className="bars">{data.map(([k, v]) => <div key={k} className="barc"><span className="bv">{v}</span><i style={{ height: Math.max(3, v / mx * 140) }} /><span className="bk">{k}</span></div>)}{!data.length && <div className="none">No data</div>}</div></div>; };
export default function Page() {
  const [loaded, setLoaded] = useState(false); const [rows, setRows] = useState([]); const [meta, setMeta] = useState({ total: 0, done: 0 });
  const [q, setQ] = useState(""); const [org, setOrg] = useState(""); const [type, setType] = useState(""); const [has, setHas] = useState("");
  const [sort, setSort] = useState({ k: "org", d: -1 }); const [open, setOpen] = useState(null); const [busy, setBusy] = useState(false);
  const [minc, setMinc] = useState(0); const [review, setReview] = useState(false); const [hideDup, setHideDup] = useState(false); const [jobs, setJobs] = useState(false);
  const [views, setViews] = useState({}); const [lists, setLists] = useState({}); const [alist, setAlist] = useState("");
  const [view, setView] = useState("research"); const [mode, setMode] = useState("list");
  const [chat, setChat] = useState(false); const [msgs, setMsgs] = useState([]); const [qn, setQn] = useState(""); const [thinking, setThinking] = useState(false);
  const [editing, setEditing] = useState(null); const [draft, setDraft] = useState(""); const [hist, setHist] = useState([]);
  const [theme, setTheme] = useState("light"); const fresh = useRef(new Set()); const since = useRef(""); const sref = useRef(null); const first = useRef(true);
  useEffect(() => { const t = localStorage.getItem("wb-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); setTheme(t); }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem("wb-theme", theme); }, [theme]);
  useEffect(() => { const k = e => { if (e.key === "/" && document.activeElement.tagName !== "INPUT") { e.preventDefault(); sref.current?.focus(); } if (e.key === "Escape") setOpen(null); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await (await fetch("/api/rows" + (since.current ? "?since=" + encodeURIComponent(since.current) : ""), { cache: "no-store" })).json();
        if (stop) return; since.current = r.now; setMeta({ total: r.total, done: r.done });
        if (r.rows.length) setRows(cur => { const m = new Map(cur.map(x => [x.inputUrl, x])); r.rows.forEach(x => { if (!first.current) fresh.current.add(x.inputUrl); m.set(x.inputUrl, x); }); first.current = false; return [...m.values()]; });
        else first.current = false;
        setLoaded(true);
      } catch {}
    };
    tick(); const id = setInterval(tick, 4000); return () => { stop = true; clearInterval(id); };
  }, []);
  const ok = rows.filter(r => r.status === "ok");
  const dupOf = useMemo(() => { const seen = new Map(), out = new Map(); const key = r => { try { return new URL(r.url).hostname.replace(/^www\./, "").split(".").slice(-2).join("."); } catch { return r.inputUrl; } }; const nk = r => (r.name || "").toLowerCase().replace(/[^a-z0-9]/g, ""); [...ok].sort((a, b) => b.overall - a.overall).forEach(r => { const ks = [key(r), nk(r).length > 6 ? "n:" + nk(r) : ""].filter(Boolean); const hit = ks.find(k => seen.has(k)); if (hit) out.set(r.inputUrl, seen.get(hit)); else ks.forEach(k => seen.set(k, r.name)); }); return out; }, [ok]);
  const needsReview = r => !r.reviewed && r.org === "Yes" ? (r.overall < 70 || !r.email?.v) : r.org === "Maybe";
  const trends = useMemo(() => { const mon = {}, fit = { Yes: 0, Maybe: 0, No: 0 }, ty = {}, sc = { "0-24": 0, "25-49": 0, "50-74": 0, "75-100": 0 };
    ok.forEach(r => { fit[r.org] = (fit[r.org] || 0) + 1; ty[r.type] = (ty[r.type] || 0) + 1; sc[r.overall < 25 ? "0-24" : r.overall < 50 ? "25-49" : r.overall < 75 ? "50-74" : "75-100"]++;
      (r.events?.list || []).forEach(e => { const d = new Date(e.date); if (!isNaN(d) && d.getFullYear() >= 2026 && d.getFullYear() <= 2028) { const k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); mon[k] = (mon[k] || 0) + 1; } }); });
    return { mon: Object.entries(mon).sort(), fit: Object.entries(fit), ty: Object.entries(ty), sc: Object.entries(sc) }; }, [ok]);
  const failedRows = rows.filter(r => r.status !== "ok");
  const list = useMemo(() => {
    const s = q.toLowerCase(), ord = { Yes: 3, Maybe: 2, No: 1 };
    let l = (view === "bookmarks" ? ok.filter(r => r.bookmarked) : view === "lists" ? ok.filter(r => (lists[alist] || []).includes(r.inputUrl)) : ok).filter(r => r.overall >= minc && (!review || needsReview(r)) && (!hideDup || !dupOf.has(r.inputUrl)) && (!org || r.org === org) && (!type || r.type === type) && (!s || [r.name, r.url, r.email?.v, r.address?.v, ...(r.events?.list || []).map(e => e.v)].join(" ").toLowerCase().includes(s))
      && (!has || (has === "email" ? r.email?.v : has === "addr" ? r.address?.v : r.events?.list?.length)));
    const g = r => sort.k === "name" ? (r.name || "").toLowerCase() : sort.k === "org" ? ord[r.org] * 1000 + r.overall : r[sort.k] ?? 0;
    return l.sort((a, b) => (g(a) > g(b) ? 1 : -1) * sort.d);
  }, [ok, q, org, type, has, sort, minc, review, hideDup, dupOf, view]);
  const calendar = useMemo(() => { const m = {}; const now = new Date(); list.forEach(r => (r.events?.list || []).forEach(e => { let d = new Date(e.date); if (!isNaN(d) && !/\d{4}/.test(String(e.date || ""))) { d = new Date(String(e.date) + " " + now.getFullYear()); if (!isNaN(d) && d < new Date(now - 30 * 864e5)) d.setFullYear(d.getFullYear() + 1); } const old = !isNaN(d) && d < new Date(now - 30 * 864e5); if (old) return; const k = isNaN(d) ? "Date not given" : d.toLocaleString("en", { month: "long", year: "numeric" }); const t = isNaN(d) ? 9e15 : +d; (m[k] = m[k] || { t, items: [] }).items.push({ ...e, org: r.name, t, row: r }); })); return Object.entries(m).sort((a, b) => a[1].t - b[1].t); }, [list]);
  const scan = async () => { setBusy(true); try { for (let i = 0; i < 60; i++) { const r = await (await fetch("/api/scan", { method: "POST" })).json(); if (!r.scanned || !r.remaining) break; } } finally { setBusy(false); } };
  const post = (inputUrl, field, value) => fetch("/api/edit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ inputUrl, field, value }) });
  const patch = (r, f, v) => { const n = f === "reviewed" ? { ...r, reviewed: v === "1" } : f === "org" ? { ...r, org: v, edited: [...(r.edited || []), "org"] } : { ...r, [f]: { v, c: v ? 100 : 0, src: "edited" }, edited: [...(r.edited || []), f] }; setRows(cur => cur.map(x => x.inputUrl === r.inputUrl ? n : x)); setOpen(n); };
  useEffect(() => { setEditing(null); }, [open?.inputUrl]);
  const [me, setMe] = useState(null); useEffect(() => { fetch("/api/auth/me").then(r => r.json()).then(setMe).catch(() => {}); }, []);
  const signOut = async () => { await fetch("/api/auth/logout", { method: "POST" }); location.href = "/login"; };
  const [sched, setSched] = useState(null);
  const loadSched = () => fetch("/api/schedule").then(r => r.json()).then(setSched).catch(() => {});
  useEffect(() => { if (jobs) loadSched(); }, [jobs]);
  const setEvery = async every => { await fetch("/api/schedule", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ every }) }); loadSched(); };
  const refreshNow = async () => { setBusy(true); try { for (let i = 0; i < 120; i++) { const r = await (await fetch("/api/scan?refresh=1", { method: "POST" })).json(); if (!r.scanned || !r.remaining) break; } } finally { setBusy(false); loadSched(); } };
  const loadViews = () => fetch("/api/views").then(r => r.json()).then(j => { setViews(j.views || {}); setLists(j.lists || {}); }).catch(() => {});
  useEffect(() => { loadViews(); }, []);
  const vpost = async b => { await fetch("/api/views", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); await loadViews(); };
  const saveView = async () => { const name = (window.prompt("Name this view (it saves the current search and filters)") || "").trim(); if (name) await vpost({ kind: "view", action: "save", name, payload: { q, org, type, has, minc, review, hideDup } }); };
  const applyView = n => { const v = views[n]; if (!v) return; setQ(v.q || ""); setOrg(v.org || ""); setType(v.type || ""); setHas(v.has || ""); setMinc(v.minc || 0); setReview(!!v.review); setHideDup(!!v.hideDup); };
  const newList = async () => { const name = (window.prompt("Name the list (for example Competitors or Priority)") || "").trim(); if (name) { await vpost({ kind: "list", action: "create", name, payload: "" }); setAlist(name); setView("lists"); } };
  const toggleBm = async r => { const v = r.bookmarked ? "0" : "1"; await post(r.inputUrl, "bookmark", v); setRows(cur => cur.map(x => x.inputUrl === r.inputUrl ? { ...x, bookmarked: v === "1" } : x)); };
  const save = async (r, f, v) => { await post(r.inputUrl, f, v); patch(r, f, v); setEditing(null); };
  useEffect(() => { if (jobs) fetch("/api/history").then(r => r.json()).then(j => setHist(j.items || [])).catch(() => {}); }, [jobs]);
  const rescanAll = async () => { setBusy(true); try { for (let i = 0; i < 120; i++) { const r = await (await fetch("/api/scan?rescan=1", { method: "POST" })).json(); if (!r.scanned || !r.remaining) break; } } finally { setBusy(false); } };
  const ask = async text => { const t = (text ?? qn).trim(); if (!t || thinking) return; setQn(""); const h = msgs; setMsgs(m => [...m, { role: "user", text: t }]); setThinking(true);
    try { const r = await (await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: t, history: h }) })).json(); setMsgs(m => [...m, { role: "ai", text: r.answer || r.error || "No answer" }]); } catch { setMsgs(m => [...m, { role: "ai", text: "Network error, try again." }]); } finally { setThinking(false); } };
  const xlsx = async () => {
    const X = await import("xlsx"); const h = ["Name", "URL", "Organiser", "Type", "Email", "Email confidence", "Phone", "Address", "Address confidence", "Upcoming events", "Overall confidence", "Completeness", "Approved"];
    const ws = X.utils.aoa_to_sheet([h, ...list.map(r => [r.name, r.url, r.org, r.type, r.email.v, r.email.c, r.phone.v, r.address.v, r.address.c, r.events.list.map(x => x.v + (x.date ? " (" + x.date + ")" : "")).join(" | "), r.overall, r.completeness, r.reviewed ? "yes" : ""].map(c => typeof c === "string" ? fx(c) : c))]);
    ws["!cols"] = [28, 34, 10, 20, 30, 10, 18, 50, 10, 60, 10, 10, 9].map(w => ({ wch: w })); ws["!freeze"] = { xSplit: 0, ySplit: 1 };
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "Organisers"); X.writeFile(wb, "warpbay-organisers.xlsx");
  };
  const renderRun = async () => { setBusy(true); try { for (let i = 0; i < 30; i++) { const r = await (await fetch("/api/render?n=3", { method: "POST" })).json(); if (r.error || !r.scanned || !r.remaining) break; } } finally { setBusy(false); } };
  const [fillMsg, setFillMsg] = useState("");
  const fillGaps = async () => { setBusy(true); setFillMsg("Following linked pages\u2026"); let tried = 0, got = 0, fields = 0, quota = 0; try { for (let i = 0; i < 60; i++) { const r = await (await fetch("/api/enrich?n=4", { method: "POST" })).json(); if (r.error) { if (/quota|rate|429|timeout/i.test(r.error) && (quota = (typeof quota === "number" ? quota : 0) + 1) <= 10) { setFillMsg("Google Sheets is busy, waiting a moment\u2026"); await new Promise(z => setTimeout(z, 30000)); continue; } setFillMsg("Stopped: " + r.error); return; } tried += r.scanned; got += r.filled.length; fields += r.filled.reduce((a, f) => a + f.got.length, 0); setFillMsg(`Checked ${tried} organisers, filled ${fields} gaps in ${got}. ${r.remaining} left\u2026`); if (!r.scanned || !r.remaining) break; } setFillMsg(`Done. Checked ${tried} organisers, filled ${fields} missing fields in ${got} of them. Only empty fields are filled, nothing is overwritten.`); } catch { setFillMsg("Stopped. Try again."); } finally { setBusy(false); } };
  const retryFailed = async () => { setBusy(true); try { for (let i = 0; i < 20; i++) { const r = await (await fetch("/api/scan?retry=1", { method: "POST" })).json(); if (!r.scanned || !r.remaining) break; } } finally { setBusy(false); } };
  const fx = v => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t) && !/^\+?[\d\s().-]+$/.test(t)) t = "'" + t; return t; };
  const csv = () => {
    const h = ["Name", "URL", "Organiser", "Type", "Email", "Email confidence", "Phone", "Address", "Address confidence", "Upcoming events", "Confidence", "Completeness"];
    const e = v => '"' + fx(v).replace(/"/g, '""') + '"';
    const body = list.map(r => [r.name, r.url, r.org, r.type, r.email.v, r.email.c, r.phone.v, r.address.v, r.address.c, r.events.list.map(x => x.v).join(" | "), r.overall, r.completeness].map(e).join(","));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([[h.map(e).join(","), ...body].join("\n")], { type: "text/csv" })); a.download = "organisers.csv"; a.click();
  };
  const hb = (k, t) => <button onClick={() => setSort(s => ({ k, d: s.k === k ? -s.d : -1 }))}>{t}{sort.k === k ? (sort.d > 0 ? " \u2191" : " \u2193") : ""}</button>;
  const pct = meta.total ? Math.round(meta.done / meta.total * 100) : 0;
  const dom = u => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return (<>
    <div className="top"><div className="brand"><Mark />WarpBay<small>Organisers</small></div><span className="pulse"><i />live</span><span className="sp" />
      <button className="btn" onClick={() => setTheme(t => t === "dark" ? "light" : "dark")} aria-label="Toggle theme">{theme === "dark" ? "\u2600 Light" : "\u263E Dark"}</button>
      {me?.email && <button className="btn" onClick={signOut} title={me.email}>Sign out</button>}<button className="btn" onClick={() => setChat(true)}>Ask AI</button><button className="btn" onClick={() => setJobs(true)}>Scans{failedRows.length ? " \u00b7 " + failedRows.length + " failed" : ""}</button><button className="btn" onClick={csv}>Export CSV</button><button className="btn" onClick={xlsx}>Export Excel</button><button className="btn pri" onClick={scan} disabled={busy}>{busy ? "Scanning\u2026" : "Scan all"}</button></div>
    <nav className="rail"><div className="rl"><Mark /></div>{[["research", "Research", "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm9 16-4-4"], ["bookmarks", "Saved", "M6 4h12v17l-6-4-6 4z"], ["trends", "Trends", "M4 20V10m6 10V4m6 16v-8m6 8H2"], ["lists", "Lists", "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"], ["discover", "Discover", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm3.5 5.5-2 5-5 2 2-5z"], ...(me?.admin ? [["access", "Access", "M16 11a4 4 0 1 0-8 0m-4 9a8 8 0 0 1 16 0"]] : []), ["import", "Import", "M12 4v12m-5-5 5 5 5-5M5 20h14"]].map(([k, t, d]) => <button key={k} className={view === k ? "on" : ""} onClick={() => setView(k)} title={t}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg><span>{t}</span></button>)}
      <button onClick={() => setChat(true)} title="Ask AI"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5h16v11H9l-5 4z" /></svg><span>Ask AI</span></button>
      <button onClick={() => setJobs(true)} title="Scans"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 0 1 14-5l2 2m0-5v5h-5M20 12a8 8 0 0 1-14 5l-2-2m0 5v-5h5" /></svg><span>Scans</span></button></nav>
    <div className="wrap shell">{view === "trends" && <div><h1 className="vt">Trends</h1><p className="vs">What the scanned organisers are doing, from the data in the sheet. Upcoming events by month, fit, type and score.</p>
      <div className="cards"><Bars title="Upcoming events by month" data={trends.mon} wide /><Bars title="Organiser fit" data={trends.fit} /><Bars title="Event type" data={trends.ty} /><Bars title="Confidence score" data={trends.sc} /></div></div>}
    {view === "discover" && <Discover onAdded={() => setMeta(m => ({ ...m }))} />}
    {view === "access" && <Access />}
    {view === "import" && <Importer onDone={() => setMeta(m => ({ ...m }))} />}
    {view !== "trends" && view !== "import" && view !== "discover" && view !== "access" && <>
      <div className="hero"><div><h1>Find the people who <em>run</em> the shows.</h1><p>Organiser websites scanned for contact details and upcoming events. Every field shows where it came from and how sure we are. Blank means no evidence.</p></div>
        <div className="ledger"><div><b>{meta.done}<span style={{ fontSize: 14 }}> / {meta.total}</span></b><span>Scanned</span></div><div><b>{ok.filter(r => r.org === "Yes").length}</b><span>Organisers</span></div><div><b>{ok.filter(r => r.email?.v).length}</b><span>With email</span></div><div><b>{ok.filter(r => r.address?.v).length}</b><span>With address</span></div></div></div>
      <div className="track"><i style={{ width: pct + "%" }} /></div>
      {view === "lists" && <div className="bar" style={{ marginTop: -6, flexWrap: "wrap" }}><span style={{ color: "var(--mute)", fontSize: 13 }}>Lists</span>{Object.keys(lists).map(n => <button key={n} className={"btn" + (alist === n ? " pri" : "")} onClick={() => setAlist(n)}>{n} ({lists[n].length})</button>)}<button className="btn" id="newlist" onClick={newList}>+ New list</button>{alist && <button className="btn" onClick={() => { if (window.confirm("Delete list " + alist + "? Organisers are not deleted.")) { vpost({ kind: "list", action: "delete", name: alist, payload: "" }); setAlist(""); } }}>Delete list</button>}</div>}
      <div className="bar" style={{ marginTop: -6, flexWrap: "wrap" }}><span style={{ color: "var(--mute)", fontSize: 13 }}>Saved views</span>{Object.keys(views).map(n => <span key={n} className="chip" style={{ cursor: "pointer" }} onClick={() => applyView(n)}>{n}<button style={{ border: 0, background: "none", cursor: "pointer", color: "var(--mute)" }} title="Delete view" onClick={e => { e.stopPropagation(); vpost({ kind: "view", action: "delete", name: n }); }}>{"\u00d7"}</button></span>)}<button className="btn" id="saveview" onClick={saveView}>Save current view</button></div>
      <div className="bar"><label className="search"><svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="var(--mute)" strokeWidth="1.6" strokeLinecap="round"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg><input ref={sref} placeholder="Search name, email, address, event" value={q} onChange={e => setQ(e.target.value)} /><kbd>/</kbd></label>
        <Seg v={org} set={setOrg} opts={[["", "All"], ["Yes", "Yes"], ["Maybe", "Maybe"], ["No", "No"]]} />
        <Seg v={type} set={setType} opts={[["", "Any type"], ["Conference", "Conference"], ["Exhibition/Trade show", "Exhibition"]]} />
        <Seg v={has} set={setHas} opts={[["", "Any data"], ["email", "Email"], ["addr", "Address"], ["ev", "Events"]]} /></div>
      <div className="bar" style={{ marginTop: -6 }}><Seg v={mode} set={setMode} opts={[["list", "List"], ["map", "Map"], ["calendar", "Calendar"]]} /><label className="tgl"><input type="range" min="0" max="95" step="5" value={minc} onChange={e => setMinc(+e.target.value)} /> <span>Min score {minc || "any"}</span></label>
        <Seg v={review ? "r" : ""} set={v => setReview(v === "r")} opts={[["", "All rows"], ["r", "Needs review (" + ok.filter(needsReview).length + ")"]]} />
        <Seg v={hideDup ? "d" : ""} set={v => setHideDup(v === "d")} opts={[["", "Show duplicates"], ["d", "Hide duplicates (" + dupOf.size + ")"]]} /><span style={{ color: "var(--mute)", fontSize: 12 }}>{list.length} shown</span></div>
      {mode === "map" ? <MapView rows={list} onOpen={setOpen} /> : mode === "calendar" ? <div className="cal">{calendar.map(([m, g]) => <div key={m} className="calm"><h3>{m}<small>{g.items.length}</small></h3>{g.items.sort((a, b) => a.t - b.t).map((e, i) => <div className="cale" key={i} onClick={() => setOpen(e.row)}><b>{e.v}</b><span>{e.org}{e.date ? " \u00b7 " + e.date : ""}</span></div>)}</div>)}{!calendar.length && <div className="empty">No dated events in this view.</div>}</div> : <div className="list">
        <div className="head"><span>{hb("name", "Organiser")}</span><span>{hb("org", "Fit")}</span><span>Email</span><span>Address</span><span>Upcoming</span><span style={{ textAlign: "right" }}>{hb("overall", "Score")}</span></div>
        {list.map((r, i) => <div key={r.inputUrl} className={"item" + (fresh.current.has(r.inputUrl) ? " fresh" : "")} style={{ animationDelay: Math.min(i, 12) * 25 + "ms" }} onClick={() => setOpen(r)}>
          <div style={{ minWidth: 0 }}><div className="nm"><button className={"star" + (r.bookmarked ? " on" : "")} title="Bookmark" onClick={e => { e.stopPropagation(); toggleBm(r); }}>{r.bookmarked ? "\u2605" : "\u2606"}</button>{r.name}{dupOf.has(r.inputUrl) && <span className="dup" title={"Same organiser as " + dupOf.get(r.inputUrl)}>duplicate</span>}</div><div className="dom">{dom(r.url)}</div></div>
          <div><span className={"chip " + r.org}><span>{r.org}</span></span></div>
          <div className={"cell" + (r.email.v ? "" : " none")}>{r.email.v || "\u2014"}</div>
          <div className={"cell" + (r.address.v ? "" : " none")}>{r.address.v || "\u2014"}</div>
          <div className={"cell" + (r.events.list.length ? "" : " none")}>{r.events.list.slice(0, 2).map(e => e.v).join(" \u00b7 ") || "\u2014"}</div>
          <Ring c={r.overall} /></div>)}
        {!list.length && <div className="empty"><Empty /><div>{!loaded ? "Loading organisers…" : rows.length ? "Nothing matches these filters." : "No data yet. Press Scan next batch."}</div></div>}
      </div>}</>}</div>
    {chat && <><div className="scrim" onClick={() => setChat(false)} /><aside className="drawer" style={{ display: "flex", flexDirection: "column" }}><button className="btn" onClick={() => setChat(false)} style={{ alignSelf: "flex-end" }}>Close</button><h2>Ask the data</h2>
      <p style={{ color: "var(--mute)", fontSize: 13, marginTop: -6 }}>Answers come only from the organisers in the sheet. If it is not in the data, it says so.</p>
      <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 10, padding: "8px 0" }}>
        {!msgs.length && ["How many organisers have an email and upcoming events?", "List organisers in Mumbai", "Which conferences are in 2027?", "Which organisers have no address?"].map(x => <button key={x} className="btn" style={{ textAlign: "left", whiteSpace: "normal" }} onClick={() => ask(x)}>{x}</button>)}
        {msgs.map((m, i) => <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "92%", whiteSpace: "pre-wrap", fontSize: 14, lineHeight: 1.5, padding: "9px 12px", borderRadius: 12, background: m.role === "user" ? "var(--accent)" : "var(--soft)", color: m.role === "user" ? "#fff" : "inherit" }}>{m.text}</div>)}
        {thinking && <div style={{ color: "var(--mute)", fontSize: 13 }}>Reading the data\u2026</div>}</div>
      <div style={{ display: "flex", gap: 6 }}><input className="inp" placeholder="Ask about the organisers" value={qn} onChange={e => setQn(e.target.value)} onKeyDown={e => e.key === "Enter" && ask()} /><button className="btn pri" onClick={() => ask()} disabled={thinking}>Ask</button></div></aside></>}
    {jobs && <><div className="scrim" onClick={() => setJobs(false)} /><aside className="drawer"><button className="btn" onClick={() => setJobs(false)} style={{ float: "right" }}>Close</button><h2>Scans</h2>
      <div className="fld" id="schedbox"><small><span>Automatic data refresh</span><span>{sched ? (sched.every === "off" ? "off" : sched.every) : "\u2026"}</span></small>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>{[["off", "Off"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"]].map(([k, t]) => <button key={k} className={"btn" + (sched?.every === k ? " pri" : "")} onClick={() => setEvery(k)}>{t}</button>)}<button className="btn" onClick={refreshNow} disabled={busy || !sched || sched.every === "off"}>Refresh due sites now</button></div>
        <div className="none" style={{ textAlign: "left" }}>{sched && sched.every !== "off" ? `${sched.stale} of ${sched.total} sites are older than ${sched.every === "daily" ? "1 day" : sched.every === "weekly" ? "7 days" : "30 days"}. ` : ""}A background run happens once a day around 2:30 PM IST (free hosting allows one) and refreshes up to 6 due sites, new sites first. &quot;Refresh due sites now&quot; does the rest while this page is open.</div></div>
      <div className="fld"><small><span>Progress</span><span>{meta.done} of {meta.total}</span></small><div className="meter"><i style={{ width: pct + "%", background: "var(--accent)" }} /></div></div>
      <div className="fld"><small><span>Loaded</span><span>{ok.length}</span></small><small><span>Failed</span><span>{failedRows.length}</span></small><small><span>Waiting</span><span>{Math.max(0, meta.total - meta.done)}</span></small></div>
      <div style={{ display: "flex", gap: 8, margin: "12px 0" }}><button className="btn pri" onClick={scan} disabled={busy}>{busy ? "Working\u2026" : "Scan waiting sites"}</button><button className="btn" onClick={rescanAll} disabled={busy}>Re-scan with AI</button><button className="btn" onClick={renderRun} disabled={busy}>Retry with browser</button><button className="btn" onClick={retryFailed} disabled={busy || !failedRows.length}>Retry failed</button><button className="btn" onClick={fillGaps} disabled={busy}>Fill gaps from linked pages</button></div>{fillMsg && <div style={{ fontSize: 13, color: "var(--mute)", margin: "0 0 12px" }}>{fillMsg}</div>}
      <div className="fld"><small><span>Failed sites</span><span>reason</span></small>{failedRows.map(r => <div className="ev" key={r.inputUrl}><div>{dom(r.inputUrl)}</div><span>{r.error || "unknown"}</span></div>)}{!failedRows.length && <div className="none">None</div>}</div>
      <div className="fld"><small><span>Recent changes between scans</span><span>{hist.length}</span></small>{hist.slice(0, 30).map((h, i) => <div className="ev" key={i}><div>{dom(h.u)} · {h.f}</div><span>{(h.o || "none").slice(0, 60)} \u2192 {(h.n || "none").slice(0, 60)}</span></div>)}{!hist.length && <div className="none">No changes recorded yet</div>}</div></aside></>}
    {open && <><div className="scrim" onClick={() => setOpen(null)} /><aside className="drawer"><button className="btn" onClick={() => setOpen(null)} style={{ float: "right" }}>Close  esc</button>
      <span className={"chip " + open.org}><span>{open.org} · {open.type}</span></span><h2>{open.name}</h2><a href={open.url} target="_blank" rel="noreferrer">{dom(open.url)} ↗</a>
      <p className="mute" style={{ color: "var(--mute)" }}>{open.description}</p>
      <div className="fld"><small><span>Lists</span><span>{Object.keys(lists).filter(n => lists[n].includes(open.inputUrl)).length} of {Object.keys(lists).length}</span></small><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{Object.keys(lists).map(n => { const on = lists[n].includes(open.inputUrl); return <button key={n} className={"btn" + (on ? " pri" : "")} onClick={() => vpost({ kind: "list", action: on ? "remove" : "add", name: n, payload: open.inputUrl })}>{on ? "\u2713 " : "+ "}{n}</button>; })}<button className="btn" onClick={newList}>+ New list</button></div></div>
      {[["email", "Email", open.email], ["phone", "Phone", open.phone], ["address", "Address", open.address]].map(([k, t, f]) => <div className="fld" key={k}><small><span>{t}</span><span>{f.c ? f.c + (f.src ? " \u00b7 " + f.src : "") : "no evidence"}</span></small>
        {editing === k ? <div style={{ display: "flex", gap: 6 }}><input className="inp" autoFocus value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => e.key === "Enter" && save(open, k, draft)} /><button className="btn pri" onClick={() => save(open, k, draft)}>Save</button><button className="btn" onClick={() => setEditing(null)}>Cancel</button></div>
          : <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><div className={f.v ? "" : "none"}>{f.v || "Not found, left blank"}</div><button className="btn" onClick={() => { setEditing(k); setDraft(f.v || ""); }}>Edit</button></div>}<div className="meter"><i style={{ width: f.c + "%", background: col(f.c) }} /></div></div>)}
      <div className="fld"><small><span>Fit</span><span>{open.edited?.includes("org") ? "edited" : "auto"}</span></small><Seg v={open.org} set={v => save(open, "org", v)} opts={[["Yes", "Yes"], ["Maybe", "Maybe"], ["No", "No"]]} /></div>
      <div className="fld"><small><span>Upcoming events</span><span>{open.events.c || 0}</span></small>{open.events.list.map(e => <div className="ev" key={e.v}><div>{e.v}</div><span>{e.date || e.src}</span></div>)}{!open.events.list.length && <div className="none">None found</div>}<div className="meter"><i style={{ width: open.events.c + "%", background: col(open.events.c) }} /></div></div>
      <div style={{ margin: "12px 0" }}><button className={"btn" + (open.reviewed ? "" : " pri")} onClick={() => save(open, "reviewed", open.reviewed ? "0" : "1")}>{open.reviewed ? "\u2713 Approved, undo" : "Approve this row"}</button></div>
      <div className="fld"><small><span>Overall</span><span>{open.overall} · {open.completeness}% complete</span></small><div className="none">Scanned {open.scannedAt}</div></div></aside></>}
  </>);
}
