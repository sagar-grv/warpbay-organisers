"use client";
import { useEffect, useState, useCallback } from "react";
import { parse } from "./Importer";
const FIELDS = [["company", "Company"], ["website", "Website"], ["email", "Email"], ["phone", "Phone"], ["address", "Address"], ["event", "Event"], ["event_date", "Event date"], ["domain_match", "Domain match"]];
const DEPTHS = [[1, "Depth 1: homepage only", "Scrape only the homepage. Start here when you can."], [2, "Depth 2: homepage + navigation", "Also reads About, Events, Services and Contact pages."], [3, "Depth 3: include external homepages", "Everything in depth 2, plus only the homepages of outside sites linked from those pages."]];
const lab = o => o === true ? "Organizer" : o === false ? "Not organizer" : "Unverified";
export default function Jobs() {
  const [jobs, setJobs] = useState([]); const [sel, setSel] = useState(""); const [det, setDet] = useState(null); const [mode, setMode] = useState("new");
  const [name, setName] = useState(""); const [depth, setDepth] = useState(1); const [cond, setCond] = useState("Event organisers that run their own exhibitions, trade shows or conferences. Not stand builders or equipment suppliers."); const [fields, setFields] = useState(["company", "website", "email", "event"]);
  const [urls, setUrls] = useState(null); const [fname, setFname] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false); const [onlyTrue, setOnlyTrue] = useState(true);
  const loadList = useCallback(() => fetch("/api/jobs").then(r => r.json()).then(j => setJobs(j.jobs || [])).catch(() => {}), []);
  const loadDet = useCallback(id => fetch("/api/jobs?id=" + id).then(r => r.json()).then(j => j.error ? null : setDet(j)).catch(() => {}), []);
  useEffect(() => { loadList(); }, [loadList]); useEffect(() => { if (sel) loadDet(sel); }, [sel, loadDet]);
  const pick = async f => { if (!f) return; setFname(f.name); setMsg(""); let rows; if (/\.xlsx?$/i.test(f.name)) { const X = await import("xlsx"); const wb = X.read(await f.arrayBuffer()); rows = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" }).map(r => r.map(String)); } else rows = parse(await f.text()); const head = (rows[0] || []).map(x => x.toLowerCase()); let c = head.findIndex(h => /(url|website|site|domain|web)/.test(h)); const hasHead = c >= 0 || (rows[0] || []).some(h => /[a-z]/i.test(h) && !/\./.test(h)); if (c < 0) c = Math.max(0, (rows[1] || rows[0] || []).findIndex(v => /\./.test(v))); setUrls(rows.slice(hasHead ? 1 : 0).map(r => (r[c] || "").trim()).filter(Boolean)); if (!name) setName(f.name.replace(/\.\w+$/, "")); };
  const submit = async () => { setBusy(true); setMsg(""); try { let id = "", added = 0, bad = 0, dup = 0; for (let i = 0; i < urls.length; i += 500) { setMsg(`Uploading ${Math.min(i + 500, urls.length)} of ${urls.length}...`); const r = await (await fetch("/api/jobs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, depth, conditions: cond, fields, urls: urls.slice(i, i + 500), jobId: id || undefined, total: urls.length }) })).json(); if (r.error) throw new Error(r.error); id = id || r.jobId; added += r.added; bad += r.bad; dup += r.dup; } setMsg(`Job created: ${added} websites queued (${dup} duplicates and ${bad} invalid removed).`); setUrls(null); setFname(""); await loadList(); setSel(id); setMode("view"); } catch (e) { setMsg(e.message || "Upload failed."); } setBusy(false); };
  const hide = async () => { if (!confirm("Hide this job from the list? Its data is kept.")) return; await fetch("/api/jobs?hide=" + sel, { method: "POST" }); setSel(""); setDet(null); setMode("new"); loadList(); };
  const runAll = async () => { setBusy(true); window.__wbStop = false; try { for (;;) { const rs = await Promise.all(Array.from({ length: 10 }, (_, i) => fetch("/api/jobs?run=" + sel + "&n=5&slot=" + i, { method: "POST" }).then(r => r.json()).catch(() => ({ error: 1 })))); await loadDet(sel); if (!rs.reduce((a, j) => a + (j.done || 0), 0) || window.__wbStop) break; } } catch {} await loadList(); setBusy(false); };
  const rows = (det?.rows || []).filter(r => r.status === "done" ? (!onlyTrue || r.r.organizer === true) : !onlyTrue);
  const pct = det && det.job.total ? Math.round(100 * (det.job.total - det.counts.waiting) / det.job.total) : 0;
  const shown = det?.job.fields?.length ? det.job.fields : FIELDS.map(f => f[0]);
  return (<div><h1 className="vt">Screening jobs</h1><p className="vs">Each upload is its own job with its own depth, conditions and results. Jobs never merge. To go deeper on unverified sites, download them and upload them as a new job.</p>
    <div className="bar"><button className={"btn" + (mode === "new" ? " on" : "")} onClick={() => setMode("new")}>New job</button>{jobs.map(j => <button key={j.id} className={"btn" + (sel === j.id && mode === "view" ? " on" : "")} onClick={() => { setSel(j.id); setMode("view"); }}>{j.name} · {j.state}</button>)}</div>
    {mode === "new" && <div className="card" style={{ padding: 16 }}>
      <p style={{ margin: "0 0 8px" }}><b>1. Upload</b> a CSV or Excel file of website URLs.</p>
      <label className="btn pri" style={{ cursor: "pointer" }}>Choose file<input type="file" accept=".csv,.xlsx,.xls" hidden onChange={e => pick(e.target.files[0])} /></label> {urls && <span className="vs"> {fname}: {urls.length} rows</span>}
      <p style={{ margin: "16px 0 6px" }}><b>2. Crawler depth</b> (one per upload)</p>
      {DEPTHS.map(([d, t, s]) => <label key={d} style={{ display: "block", margin: "4px 0" }}><input type="radio" checked={depth === d} onChange={() => setDepth(d)} /> <b>{t}</b> <span className="vs">{s}</span></label>)}
      <p style={{ margin: "16px 0 6px" }}><b>3. Screening conditions</b></p><textarea value={cond} onChange={e => setCond(e.target.value)} rows={3} style={{ width: "100%", maxWidth: 640 }} />
      <p style={{ margin: "16px 0 6px" }}><b>4. Fields you want in the output</b></p><div>{FIELDS.map(([k, t]) => <label key={k} style={{ marginRight: 14 }}><input type="checkbox" checked={fields.includes(k)} onChange={e => setFields(e.target.checked ? [...fields, k] : fields.filter(x => x !== k))} /> {t}</label>)}</div>
      <p style={{ margin: "16px 0 6px" }}><b>Job name</b></p><input value={name} onChange={e => setName(e.target.value)} style={{ width: 320 }} />
      <div style={{ marginTop: 16 }}><button className="btn pri" disabled={busy || !urls?.length} onClick={submit}>{busy ? "Working..." : `Create job${urls ? " with " + urls.length + " websites" : ""}`}</button> <span className="vs">{msg}</span></div></div>}
    {mode === "view" && det && <div>
      <div className="card" style={{ padding: 14, margin: "8px 0" }}><b>{det.job.name}</b> · depth {det.job.depth} · {det.state}
        <div style={{ height: 6, background: "var(--line, #e5e5e5)", borderRadius: 3, margin: "8px 0", maxWidth: 420 }}><div style={{ height: 6, width: pct + "%", background: "var(--ink, #111)", borderRadius: 3 }} /></div>
        <p className="vs" style={{ margin: "0 0 8px" }}>{det.job.total - det.counts.waiting} of {det.job.total} done · Organizer {det.counts.organizer} · Not organizer {det.counts.notOrganizer} · Unverified {det.counts.unverified} · Failed {det.counts.failed}</p>
        {det.state !== "running" && det.counts.unverified > 0 && <p className="vs" style={{ margin: "0 0 8px" }}><b>Next step:</b> {det.job.depth < 3 ? `download the unverified URLs and upload them as a new job at Depth ${det.job.depth + 1}.` : "Depth 3 is the deepest scan. Keep these unverified URLs for manual review."}</p>}
        <p className="vs" style={{ margin: "0 0 8px" }}>Conditions: {det.job.conditions}</p>
        <button className="btn pri" disabled={busy || !det.counts.waiting} onClick={runAll}>{busy ? "Processing batches of 50..." : "Process in batches of 50"}</button>{busy && <button className="btn" style={{ marginLeft: 8 }} onClick={() => { window.__wbStop = true; }}>Pause</button>}<button className="btn" style={{ marginLeft: 8 }} disabled={busy} onClick={hide}>Hide job</button></div>
      <div className="bar"><button className={"btn" + (onlyTrue ? " on" : "")} onClick={() => setOnlyTrue(true)}>Organizers only</button><button className={"btn" + (!onlyTrue ? " on" : "")} onClick={() => setOnlyTrue(false)}>All results</button>
        {["organizers", "unverified", "failed"].map(k => <span key={k}><a className="btn" href={`/api/jobs?id=${det.job.id}&export=${k}`}>{k === "organizers" ? "Organizers CSV" : k === "unverified" ? "Unverified URLs CSV" : "Failed tasks CSV"}</a><a className="btn" href={`/api/jobs?id=${det.job.id}&export=${k}&format=xlsx`}>.xlsx</a></span>)}</div>
      {!rows.length && <div className="empty">{onlyTrue ? "No organizers yet. Process the job, or switch to All results." : "Nothing here yet."}</div>}
      <div className="blist">{rows.slice(0, 300).map(r => <div key={r.url} className="brow" style={{ "--c": "minmax(0,1.3fr) 120px minmax(0,2fr) minmax(0,1.6fr)" }}>
        <div className="nm">{r.url.replace(/^https?:\/\/(www\.)?/, "")}</div>
        <span className={"sb " + (r.status !== "done" ? "f" : r.r.organizer === true ? "g" : r.r.organizer === false ? "l" : "f")}>{r.status === "done" ? lab(r.r.organizer) : r.status === "failed" ? "Failed" : "Waiting"}</span>
        <div className="cell">{r.status === "done" ? shown.map(k => (FIELDS.find(f => f[0] === k)?.[1] || k) + ": " + (r.r.fields?.[k] || "missing")).join(" · ") : r.error || ""}</div>
        <div className="cell">{r.status === "done" ? r.r.reason : ""}</div></div>)}</div></div>}
  </div>);
}
